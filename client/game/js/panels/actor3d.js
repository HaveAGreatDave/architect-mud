// PAVEMENT PEOPLE AS A SKINNED MESH, THEIR CLIPS BAKED INTO TEXTURES.
//
// The figure `drawActorFigure` draws on the pavement is a head on a body, which is right at a few
// pixels and reads as a placeholder once somebody is close. This module is the close-up figure: one
// skinned body (coat, trousers, shoes, hands, a face) on a 19-bone skeleton, three looping clips
// (walk, idle, wave), and a bake that skins every vertex for every frame once and returns the result
// as texture data. gl/actors.js draws it the way gl/fauna.js draws the birds: two rows of the pose
// texture picked by gl_VertexID and blended, one instanced draw for everybody.
//
// No DOM, no GL. Everything here is a pure function of its constants, so the gate
// (scripts/shapes/actors.mjs) runs it in Node and so does the Modelshop.
//
// Units are metres, Y up, the figure facing +Z with its left hand on +X. gl/actors.js maps that onto
// GLASS's ground-plane tiles; windshield.js decides how many tiles a metre is (see actorMetreTiles).

import { capMap } from '../../../shared/cap-map.js';
import { actorFace, faceHair, faceLip, FACE_LAYOUTS } from './actor-faces.js';
import { buildFigure, figureCut, figureSole, FIGURE_BONES, FIGURE_BONE, FIGURE_CUTS, FIG_SLOT } from './figure.js';
import { simplifyMesh } from './mesh-simplify.js';
import { gaitClips, gaitDir, RUN_GAIT, GAIT_ALIAS } from './actor-gait.js';
import { poleSolver, POLE } from './actor-pole.js';
import { planter } from './actor-plant.js';
import { moodClips, MOOD_ACTS, MOOD_IDLES } from './actor-moods.js';
import { momentClips, mixSteps } from './actor-moments.js';
import { rideClips } from './actor-rides.js';
import { mocapClips, setMocap, MOCAP } from './actor-mocap.js';
import { dancer, danceReader } from './actor-dance.js';
import { clubClips } from './actor-club.js';
import { MOCAP_DANCES } from './mocap-dances.js';
import { footLock } from './actor-footlock.js';
import { turner } from './actor-turn.js';
import { seater, attituder } from './actor-seat.js';
import { stooler } from './actor-stool.js';
import { stander } from './actor-stand.js';
import { climber } from './actor-stairs.js';
import { leapClips, HOP_END } from './actor-jump.js';
import { CLIP_EDITS } from './actor-clip-edits.js';
import { layClip, smearsAt } from '../../../shared/clip-layers.js';
import { strikeMarks, strikeEdit } from './fight-strike.js';

// ── Matrices: column-major 4×4, element (row r, col c) at m[c * 4 + r] ─────────────────────────────
function m4() { const m = new Float64Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; }
const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (e0, e1, x) => { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };

// ── The skeleton (figure.js FIGURE_BONES). Every rest rotation is identity, so a bind matrix is a
// translation. ──────────────────────────────────────────────────────────────────────────────────────
const BONES = FIGURE_BONES;
const B = {};
BONES.forEach((b, i) => { B[b[0]] = i; });
const REST = [];
BONES.forEach(([, p, o], i) => { REST[i] = p < 0 ? o.slice() : [REST[p][0] + o[0], REST[p][1] + o[1], REST[p][2] + o[2]]; });

function newPose() { return { r: new Float64Array(BONES.length * 3), root: [0, 0, 0] }; }
// Rotations add, so a clip can lay an overlay on a base pose.
function setR(P, bone, x, y, z) { const i = B[bone] * 3; P.r[i] += x; P.r[i + 1] += y; P.r[i + 2] += z; }
function zeroR(P, bone) { const i = B[bone] * 3; P.r[i] = P.r[i + 1] = P.r[i + 2] = 0; }

// Local rotation is Rz·Rx·Ry: flexion about X, abduction about Z, twist about Y.
// ⚠ NO NEW MATRICES BUT THE ONES IT RETURNS. fk runs for every close-up person every frame (gl/room-people.js
// figurePeople, in a room and on the street), and a walk runs it twice. Built from mul/rotX/trans it made eleven
// Float64Arrays a bone, and those allocations were two-thirds of the posing. The scratch versions below do the same
// sums in the same order, so the matrices come out bit for bit as before (the bake included).
const _rx = m4(), _ry = m4(), _rz = m4(), _t = m4(), _xy = m4(), _r = m4(), _pt = m4();
// (Every matrix here is affine: its bottom row is 0 0 0 1. So fk and skinMats leave out the terms that are a product
// with one of those zeros, and keep the rest in mulTo's order: adding a zero is exact, so the matrices still come out
// bit for bit as the full 4×4 products made them, at about a fifth of the multiplies.)
// the 3×3 corner of a·b, in mulTo's order of terms
function mul3To(o, a, b) {
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2];
  return o;
}
// `only`, when given, marks the bones wanted (with all their parents): the rest are left out of W, undefined
function fk(P, only = null) {
  const W = new Array(BONES.length);
  for (let i = 0; i < BONES.length; i++) {
    if (only && !only[i]) continue;
    const [, p, o] = BONES[i];
    let c = Math.cos(P.r[i * 3]), s = Math.sin(P.r[i * 3]);
    _rx[5] = c; _rx[6] = s; _rx[9] = -s; _rx[10] = c;
    c = Math.cos(P.r[i * 3 + 1]); s = Math.sin(P.r[i * 3 + 1]);
    _ry[0] = c; _ry[2] = -s; _ry[8] = s; _ry[10] = c;
    c = Math.cos(P.r[i * 3 + 2]); s = Math.sin(P.r[i * 3 + 2]);
    _rz[0] = c; _rz[1] = s; _rz[4] = -s; _rz[5] = c;
    // (a plain array: only the solvers and skinMats read these, and a typed array a bone was most of fk's time)
    const R = mul3To(_r, _rz, mul3To(_xy, _rx, _ry)), w = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
    if (p < 0) {
      // T is a translation: T·R is R with T's offset
      for (let k = 0; k < 3; k++) { w[k] = R[k]; w[4 + k] = R[4 + k]; w[8 + k] = R[8 + k]; }
      w[12] = o[0] + P.root[0]; w[13] = o[1] + P.root[1]; w[14] = o[2] + P.root[2];
    } else {
      // T = W[p]·trans(o): W[p]'s turn, and its offset moved by o; then T·R
      const A = W[p];
      for (let r = 0; r < 3; r++) {
        const tr = A[r] * o[0] + A[4 + r] * o[1] + A[8 + r] * o[2] + A[12 + r];
        for (let k = 0; k < 3; k++) w[k * 4 + r] = A[r] * R[k * 4] + A[4 + r] * R[k * 4 + 1] + A[8 + r] * R[k * 4 + 2];
        w[12 + r] = tr;
      }
    }
    W[i] = w;
  }
  return W;
}
// each world matrix with the bone's rest offset taken off: the same turn, its offset moved by -REST
const skinMats = (W) => W.map((w, i) => {
  const m = new Float64Array(16), q = REST[i];
  for (let k = 0; k < 12; k++) if (k % 4 !== 3) m[k] = w[k];
  for (let r = 0; r < 3; r++) m[12 + r] = w[r] * -q[0] + w[4 + r] * -q[1] + w[8 + r] * -q[2] + w[12 + r];
  m[15] = 1;
  return m;
});
// At a dancer's pole (actor-pole.js): the pose kept out of it and pressed to it where the clip means. Made on first use.
let _poleSolver = null;
const poleSolve = () => (_poleSolver ||= poleSolver({ fk, B, BONES, REST, skin: skinMats }));
// What a clip means to have on the pole at phase p ({ part: 0..1 }, actor-pole.js POLE_PARTS), mixed for two clips
const touchOf = (clip, ph) => (clip && clip.touch ? clip.touch(ph) : null);
function touchMix(a, b, k) {
  if (!a && !b) return null;
  const o = {};
  for (const [t, w] of [[a, 1 - k], [b, k]]) if (t) for (const [part, v] of Object.entries(t)) o[part] = (o[part] || 0) + v * w;
  return o;
}
// `opt.pole`: { cloud (actor-pole.js cloudOf, her own figure's), at (the pole in her frame, POLE if left out) }
// The fit is solved fresh every frame, and its passes and thresholds (a part a millimetre either side of PRESS, a hand
// just in or out of HOLD) make the correction it lays on the clip jump between frames: she shivered on the pole. So
// with an `id` (and the time, `t`, in seconds) the correction (what the fit changed, joint by joint and at the root) is
// eased toward each frame's over POLE_EASE seconds, per dancer, and laid on the clip's own pose. A gap of more than
// POLE_EASE_GAP (she's been off screen) starts it fresh. Without an id (the checks) the fit is as solved.
const POLE_EASE = 0.14, POLE_EASE_GAP = 0.5;
const _poleEase = new Map();
function atPole(pose, opt, touch) {
  const q = opt && opt.pole;
  if (!(q && q.cloud)) return pose;
  if (q.id == null) { poleSolve().fit(pose, q.cloud, q.at || POLE, touch); return pose; }
  const r0 = Float64Array.from(pose.r), root0 = pose.root.slice();
  poleSolve().fit(pose, q.cloud, q.at || POLE, touch);
  const t = Number.isFinite(q.t) ? q.t : performance.now() / 1000;
  let e = _poleEase.get(q.id);
  const fresh = !e || !(t - e.t >= 0) || t - e.t > POLE_EASE_GAP;
  if (!e) { e = { t, dr: new Float64Array(r0.length), droot: [0, 0, 0] }; _poleEase.set(q.id, e); if (_poleEase.size > 64) _poleEase.delete(_poleEase.keys().next().value); }
  const a = fresh ? 1 : 1 - Math.exp(-(t - e.t) / POLE_EASE);
  e.t = t;
  for (let i = 0; i < r0.length; i++) { e.dr[i] += (pose.r[i] - r0[i] - e.dr[i]) * a; pose.r[i] = r0[i] + e.dr[i]; }
  for (let i = 0; i < 3; i++) { e.droot[i] += (pose.root[i] - root0[i] - e.droot[i]) * a; pose.root[i] = root0[i] + e.droot[i]; }
  return pose;
}
// Feet on the floor (actor-plant.js): a standing clip says where the feet are and the legs are solved to them, so
// the hips can sway, turn and dip over feet that stay put.
// The feet's solvers (planting, a gait's legs) read only the legs off fk: they get the pelvis and the legs alone, the
// same matrices for those bones at about half the work.
const LEG_ONLY = Uint8Array.from(BONES, ([name]) => (name === 'pelvis' || /^(thigh|shin|foot|toe)[LR]$/.test(name) ? 1 : 0));
const fkLegs = (P) => fk(P, LEG_ONLY);
const { plant, replant, aimFoot, ankleAt, legTo, footTo, LEG, BALL } = planter({ fk: fkLegs, B, BONES, REST, setR, zeroR, DEG });
// a planted foot held while a change of clip settles (gl/room-people.js, after its inertializer)
export const actorFootLock = footLock({ fk: fkLegs, B, replant, LEG, sole: figureSole(), toe: BONES[B.toeL][2], ankle: REST[B.footL][1] });
// the feet stepped round in a turn on the spot (actor-turn.js): gl/room-people.js lays it on after the lock
export const actorTurnFeet = turner({ fk: fkLegs, B, replant });

// ── The mesh ───────────────────────────────────────────────────────────────────────────────────────
// Each vertex carries two bones and the weight of the first, plus a material slot the shader colours
// from the instance's outfit: 0 skin, 1 coat, 2 trousers, 3 shoes, 4 hair, 5 eyes, 6 lips.
export const ACTOR_MAT = { skin: 0, coat: 1, legs: 2, shoes: 3, hair: 4, eyes: 5, lips: 6 };
const { skin: SKIN, coat: COAT, legs: LEGS, shoes: SHOE, hair: HAIR, eyes: EYE, lips: LIP } = ACTOR_MAT;

function meshBuilder() {
  const M = { p: [], b0: [], b1: [], w: [], m: [], i: [] };
  M.vert = (x, y, z, wf, mat) => {
    const [b0, b1, w] = wf(x, y, z);
    M.p.push(x, y, z); M.b0.push(b0); M.b1.push(b1); M.w.push(w); M.m.push(mat);
    return M.p.length / 3 - 1;
  };
  return M;
}
const rigid = (b) => () => [b, b, 1];
// Joints listed top to bottom: a vertex within ±h of a joint blends the bone above into the one below.
function chainW(joints) {
  return (x, y) => {
    for (const j of joints) {
      if (y >= j.y + j.h) return [j.a, j.a, 1];
      if (y > j.y - j.h) return [j.a, j.b, smooth(j.y - j.h, j.y + j.h, y)];
    }
    const last = joints[joints.length - 1];
    return [last.b, last.b, 1];
  };
}
// Rings run top to bottom with x = cos φ and z = sin φ, so (upper k, upper k+1, lower k) winds outward.
function stitch(M, rings) {
  for (let j = 0; j < rings.length - 1; j++) {
    const u = rings[j], l = rings[j + 1], n = u.length;
    for (let k = 0; k < n; k++) { const k1 = (k + 1) % n; M.i.push(u[k], u[k1], l[k], u[k1], l[k1], l[k]); }
  }
}
function ellipsoid(M, c, r, nu, nv, wf, mat, shape) {
  const V = (x, y, z) => { if (shape) [x, y, z] = shape(x, y, z); return M.vert(x, y, z, wf, mat); };
  const top = V(c[0], c[1] + r[1], c[2]);
  const rings = [];
  for (let j = 1; j < nv; j++) {
    const th = j * Math.PI / nv, st = Math.sin(th), ct = Math.cos(th), ring = [];
    for (let k = 0; k < nu; k++) {
      const ph = k * TAU / nu;
      ring.push(V(c[0] + r[0] * st * Math.cos(ph), c[1] + r[1] * ct, c[2] + r[2] * st * Math.sin(ph)));
    }
    rings.push(ring);
  }
  const bot = V(c[0], c[1] - r[1], c[2]);
  const f = rings[0], L = rings[rings.length - 1];
  for (let k = 0; k < nu; k++) M.i.push(top, f[(k + 1) % nu], f[k]);
  stitch(M, rings);
  for (let k = 0; k < nu; k++) M.i.push(L[k], L[(k + 1) % nu], bot);
}
// A vertical loft through stations [y, rx, rz, cx, cz], top to bottom, with `sub` rings between each.
// `shape` moves each point before it's weighted; `cap` is a point that closes the top ring.
function loft(M, st, nu, sub, wf, mat, shape, cap) {
  const S = [];
  for (let i = 0; i < st.length - 1; i++) {
    for (let s = 0; s <= sub; s++) { const t = s / (sub + 1); S.push(st[i].map((v, j) => v + (st[i + 1][j] - v) * t)); }
  }
  S.push(st[st.length - 1]);
  const V = (x, y, z) => { if (shape) [x, y, z] = shape(x, y, z); return M.vert(x, y, z, wf, mat); };
  const rings = S.map(([y, rx, rz, cx, cz]) => {
    const ring = [];
    for (let k = 0; k < nu; k++) { const ph = k * TAU / nu; ring.push(V(cx + rx * Math.cos(ph), y, cz + rz * Math.sin(ph))); }
    return ring;
  });
  if (cap) { const c = V(...cap), f = rings[0]; for (let k = 0; k < nu; k++) M.i.push(c, f[(k + 1) % nu], f[k]); }
  stitch(M, rings);
}

// `lod` 0 is the close-up body. 1 is the far one, for somebody a few pixels tall. Both are the
// close-up figure's coat, trousers, shoes and hands (figure.js), sampled coarsely: the crowd wears
// what the Room Stage's people wear, just without the detail, and the far body is the same again
// with six sides to a loft and lumps for hands. Each keeps the skeleton, two bones a vertex and
// the material slots, so it plays the same clips in the same outfit.
//
// `head` false leaves out the neck, the head and everything on it, which is the close-up body the
// game bakes: gl/actors.js draws actor-head.js's head in their place, riding bk.bones. The far body
// always keeps its own, and so does actorBake({ head: true }), which the Actor Lab and the gate use.
const SLOT_MAT = { [FIG_SLOT.skin]: SKIN, [FIG_SLOT.top]: COAT, [FIG_SLOT.collar]: COAT, [FIG_SLOT.legs]: LEGS, [FIG_SLOT.shoes]: SHOE, [FIG_SLOT.gear]: SHOE };

// ── The street cut down from the close-up figure ───────────────────────────────────────────────────
// With ACTOR_BAKE.hd on, the street's bodies aren't sampled coarsely: each is the sculpted close-up
// figure (`hd`, about 21,000 triangles) cut down to the crowd's or the far body's budget by
// mesh-simplify.js, which keeps only the figure's own vertices. So the bones, the materials and the
// four body-type offsets come across by index, and the street wears the shapes the rooms do.
//
// There's a bake for each silhouette rather than one coat for everybody: a person's cut (figure.js
// FIGURE_CUTS, off the street token) picks the silhouette nearest it by its hem and its sleeve
// (actorSilhouette). Each is about 8 MB of pose textures, so four, not one a cut.
//
// The head stays actor-head.js's, riding the head bone as before: the figure's own head, neck, hair and
// eyes are left out (HD_DROP), and the old head goes on where the lab and the gate ask for one.
//
// On since 2026-11-08, ahead of the rooms' sculpted figure (sculpted-figure.md stage 6). False goes back
// to the coarse coat for everybody. Flip it before the bake starts, or call actorBakeReset after.
// `light` is a thread that never draws anybody (the build worker): its bake is the bodies' heights and their clips'
// rows alone. `release` is a thread with one GL that draws them (the foot worker): each body's frames are let go once
// they're on the GPU, and baked again if that context is ever lost (gl/actors.js meshFor).
// `skin` is what the game draws, set in the bake's worker: no baked frames at all, each body as its bind mesh, played
// through the first one's bone matrices (`skel`) as an outfit body is. The frames were 60 MB a body in memory and the
// same again on every GL context, about 640 MB in all with two contexts up; this is 2 MB. Off, the whole bake, which the
// gates and the Modelshop measure.
export const ACTOR_BAKE = { hd: true, light: false, release: false, skin: false };
export const ACTOR_SILHOUETTES = [
  { name: 'coat', cut: 'coat' },
  { name: 'jacket', cut: 'jacket' },
  { name: 'tee', cut: 'tee' },
  { name: 'long', cut: 'trench' },
];
// The silhouette a cut reads as from a street away: to the ankle, to the thigh or knee, or to the
// waist with long sleeves or bare arms. 0 whenever the street is on the one coat.
export function actorSilhouette(cut) {
  if (!ACTOR_BAKE.hd) return 0;
  const c = FIGURE_CUTS[cut];
  if (!c) return 0;
  const hem = c.top?.hem ?? 0.9, cuff = c.sleeve?.cuff;
  if (hem < 0.45) return 3;
  if (hem < 0.8) return 0;
  return cuff == null || cuff > 1 ? 2 : 1;
}
const HD_DROP = new Set([FIG_SLOT.hair, FIG_SLOT.face, FIG_SLOT.ear, FIG_SLOT.neck, FIG_SLOT.card, FIG_SLOT.eye, FIG_SLOT.lid]);
// Triangles for the crowd's body and the far one: what the coarse levels had.
const HD_TRIS = [3600, 430];
const _hdBodies = capMap(new Map(), 48);
function hdBody(lod, sil, tris = HD_TRIS[lod ? 1 : 0]) {
  const key = `${lod}:${sil}:${tris}`;
  if (_hdBodies.has(key)) return _hdBodies.get(key);
  const cut = (ACTOR_SILHOUETTES[sil] || ACTOR_SILHOUETTES[0]).cut;
  const at = (weight = null, build = 'average') => buildFigure({ cut, level: 'hd', sculpt: true, weight, build });
  const F = at();
  const keep = [];
  for (let t = 0; t < F.I.length; t += 3) {
    const a = F.I[t], b = F.I[t + 1], c = F.I[t + 2];
    if (!HD_DROP.has(F.S[a]) && !HD_DROP.has(F.S[b]) && !HD_DROP.has(F.S[c])) keep.push(a, b, c);
  }
  const cls = Uint8Array.from(F.S, (s) => SLOT_MAT[s] ?? COAT);
  const skin = (v) => { const o = []; for (let k = 0; k < 4; k++) if (F.W[v * 4 + k] > 0) o.push([F.B[v * 4 + k], F.W[v * 4 + k]]); return o; };
  const { ids, I } = simplifyMesh({ P: F.P, I: keep, cls, skin, target: tris });
  // How far each kept point moves along its normal for the three bodies and a woman's, as buildBody
  // measures the coarse mesh: the close-up figure has the same points at every weight.
  const E = at(0), Me = at(0.5), En = at(1), Wo = at(0.5, 'woman');
  const same = [E, Me, En, Wo].every((G) => G.nv === F.nv);
  const along = (G, v, H = F) => (G.P[v * 3] - H.P[v * 3]) * F.N[v * 3] + (G.P[v * 3 + 1] - H.P[v * 3 + 1]) * F.N[v * 3 + 1] + (G.P[v * 3 + 2] - H.P[v * 3 + 2]) * F.N[v * 3 + 2];
  const out = { p: [], b0: [], b1: [], w: [], m: [], body: [], i: Array.from(I) };
  // the bake has the 19 clip bones only: the close-up figure's collarbones go back on the chest
  const bake = (b) => (b === FIGURE_BONE.clavL || b === FIGURE_BONE.clavR ? FIGURE_BONE.chest : b);
  for (const v of ids) {
    const w0 = F.W[v * 4], w1 = F.W[v * 4 + 1];
    out.p.push(F.P[v * 3], F.P[v * 3 + 1], F.P[v * 3 + 2]);
    out.b0.push(bake(F.B[v * 4])); out.b1.push(bake(w1 > 0 ? F.B[v * 4 + 1] : F.B[v * 4])); out.w.push(w0 / (w0 + w1 || 1));
    out.m.push(cls[v]);
    out.body.push(same ? along(E, v) : 0, same ? along(Me, v) : 0, same ? along(En, v) : 0, same ? along(Wo, v, Me) : 0);
  }
  _hdBodies.set(key, out);
  return out;
}

function buildBody(lod = 0, head = true, sil = 0, tris = undefined) {
  const M = meshBuilder();
  const far = lod > 0;
  const N = far ? 6 : 14, SUB = far ? 0 : 1;
  const ell = (c, r, nu, nv, wf, mat, shape) => ellipsoid(M, c, r, far ? Math.max(4, nu >> 1) : nu, far ? Math.max(3, nv >> 1) : nv, wf, mat, shape);
  if (ACTOR_BAKE.hd || tris) {
    const H = hdBody(lod, sil, tris);
    for (let k = 0; k < H.p.length; k++) M.p.push(H.p[k]);
    for (let k = 0; k < H.w.length; k++) { M.b0.push(H.b0[k]); M.b1.push(H.b1[k]); M.w.push(H.w[k]); M.m.push(H.m[k]); }
    for (let k = 0; k < H.i.length; k++) M.i.push(H.i[k]);
    M.body = H.body.slice();
  } else {
    // the clothes and hands, two bones a vertex: the figure's two heaviest, renormalised
    const F = buildFigure({ cut: 'coat', level: far ? 'far' : 'crowd' });
    for (let v = 0; v < F.nv; v++) {
      const w0 = F.W[v * 4], w1 = F.W[v * 4 + 1], b1 = w1 > 0 ? F.B[v * 4 + 1] : F.B[v * 4];
      M.p.push(F.P[v * 3], F.P[v * 3 + 1], F.P[v * 3 + 2]); M.b0.push(F.B[v * 4]); M.b1.push(b1); M.w.push(w0 / (w0 + w1 || 1)); M.m.push(SLOT_MAT[F.S[v]] ?? COAT);
    }
    for (const i of F.I) M.i.push(i);
    // How far each point moves along its normal to make the three bodies and a woman's, against this one. The mesh
    // is the same at every weight, so a street body is one bake and four numbers a vertex, and any weight is free.
    const lv = far ? 'far' : 'crowd', at = (weight, build = 'average') => buildFigure({ cut: 'coat', level: lv, sculpt: true, weight, build });
    const E = at(0), Me = at(0.5), En = at(1), Wo = at(0.5, 'woman');
    M.body = [];
    const along = (G, v, H = F) => (G.P[v * 3] - H.P[v * 3]) * F.N[v * 3] + (G.P[v * 3 + 1] - H.P[v * 3 + 1]) * F.N[v * 3 + 1] + (G.P[v * 3 + 2] - H.P[v * 3 + 2]) * F.N[v * 3 + 2];
    const same = [E, Me, En, Wo].every((G) => G.nv === F.nv);
    for (let v = 0; v < F.nv; v++) M.body.push(same ? along(E, v) : 0, same ? along(Me, v) : 0, same ? along(En, v) : 0, same ? along(Wo, v, Me) : 0);
  }
  const onHead = rigid(B.head);
  if (head) {
    loft(M, [[1.57, 0.047, 0.05, 0, 0.0], [1.46, 0.052, 0.056, 0, -0.005]], N, SUB,
      chainW([{ y: 1.53, a: B.head, b: B.neck, h: 0.025 }]), SKIN);
    const jaw = (x, y, z) => { const t = clamp01((1.625 - y) / 0.085); return [x * (1 - 0.28 * t), y, z * (1 - 0.1 * t) + 0.01 * t]; };
    ell([0, 1.645, 0.012], [0.077, 0.106, 0.094], 18, 12, onHead, SKIN, jaw);
    if (!far) {
      ellipsoid(M, [0, 1.632, 0.103], [0.013, 0.024, 0.018], 8, 6, onHead, SKIN);
      ellipsoid(M, [0, 1.598, 0.093], [0.02, 0.0045, 0.006], 8, 4, onHead, LIP);
    }
    // The hair is an ellipsoid with everything under the hairline pulled up onto it: high at the
    // brow, low at the nape.
    const hair = (x, y, z) => { const f = 1.64 + 0.6 * Math.max(z, -0.1); return y < f ? [x * 0.93, f, z * 0.93] : [x, y, z]; };
    ell([0, 1.668, 0.0], [0.084, 0.094, 0.1], 18, 10, onHead, HAIR, hair);
  }
  if (head && !far) {
    for (const s of [1, -1]) {
      ellipsoid(M, [0.077 * s, 1.643, 0.0], [0.011, 0.028, 0.018], 8, 5, onHead, SKIN);
      ellipsoid(M, [0.029 * s, 1.66, 0.095], [0.012, 0.0075, 0.006], 8, 5, onHead, EYE);
      ellipsoid(M, [0.03 * s, 1.684, 0.093], [0.02, 0.005, 0.008], 8, 4, onHead, HAIR);
    }
  }
  return M;
}

// ── Clips. Each is a pose as a function of phase 0..1, and each loops. ─────────────────────────────
// A bump on the unit circle, so a curve built from them wraps cleanly at the end of the cycle.
function bump(q, c, w) { let d = q - c; d -= Math.round(d); return Math.exp(-0.5 * (d / w) * (d / w)); }

// The walk: sagittal joint curves shaped after clinical gait data. Right heel strike at 0, left at 0.5.
// The hip flexes about 28° at heel strike and extends 11° at toe-off, peaking in late swing; the knee
// has its small loading bend (16° at 14%) and its big swing bend (about 63° at 72%); the ankle rolls,
// the heel comes up from 40% while the toes bend at the ball and stay down, it pushes off at 62%, then
// clears, lifting 9° through late swing so the shoe's flat sole clears the ground (4° let the ball brush
// it). Each leg turns out a few degrees and lands a little inside the hip, so the feet fall about 12 cm
// apart rather than hip-width. The stride is 1.58 m. Shorter than that, the ankle curve has to be
// retuned with it: at a 26.5° hip the trailing toe and the leading heel swap as the lowest point in
// double support and the root solve skates the foot (scripts/shapes/actors.mjs catches it).
//
// The weight is what sells it. The pelvis drops on the swing side in a sharp dip just after each heel
// strike, when the body lands on the new foot, rather than a smooth sway; the stance hip takes it, so
// the thighs roll back against it and the feet stay under the body. The trunk leans a few degrees into
// the walk and bends over the stance leg, and the head rides level on top of all of it.
//
// Nobody walks symmetrically: the right arm swings a little further than the left, the left elbow
// stays a touch more bent, and the head sits a degree off true. Small enough that it never reads as a
// limp, enough that the walk stops looking like a metronome.
function walkPose(p) {
  const P = newPose();
  const c = Math.cos(TAU * p), s = Math.sin(TAU * p);
  // The drop on the swing side: a dip after each heel strike (right lands at 0, left at 0.5) under a
  // smaller sway, in degrees, positive when the left side is up.
  const list = -2.2 * (bump(p, 0.11, 0.075) - bump(p, 0.61, 0.075)) - 1 * s;
  const leg = (q, s, side) => {
    const hip = 8.5 + 19.5 * Math.cos(TAU * (q - 0.03)) + 2.5 * Math.sin(2 * TAU * q);
    const knee = 3 + 15 * bump(q, 0.14, 0.06) + 62 * bump(q, 0.72, 0.11);
    const ank = -6 * bump(q, 0.05, 0.035) + 11 * bump(q, 0.4, 0.11) - 20 * bump(q, 0.62, 0.055) + 9 * bump(q, 0.82, 0.08);
    setR(P, 'thigh' + s, -hip * DEG, side * 6 * DEG, (-side * 2 - 0.8 * list) * DEG);
    setR(P, 'shin' + s, knee * DEG, 0, 0);
    setR(P, 'foot' + s, -ank * DEG, 0, 0);
  };
  leg(p, 'R', -1); leg((p + 0.5) % 1, 'L', 1);
  // The pelvis turns toward the swinging leg, drops on the swing side and shifts over the stance foot,
  // a little late, because the body lands on the foot before it moves over it.
  setR(P, 'pelvis', 3 * DEG, 4.5 * DEG * c, list * DEG);
  P.root[0] = -0.024 * Math.sin(TAU * (p - 0.04));
  // The trunk leans into the walk, counter-rotates so the shoulders turn against the hips, and bends
  // back over the stance leg against the pelvis's drop; the head holds steady and level.
  setR(P, 'spine', 2.5 * DEG, -4 * DEG * c, (-0.6 * list + 1.5 * s) * DEG);
  setR(P, 'chest', 1.5 * DEG, -4.5 * DEG * c, (-0.3 * list + 0.5 * s) * DEG);
  setR(P, 'neck', -2.5 * DEG, 1.5 * DEG * c, 0.4 * list * DEG);
  setR(P, 'head', -2 * DEG + 1.4 * DEG * Math.cos(2 * TAU * p), 1.5 * DEG * c - 1 * DEG, (-1 + 0.5 * list) * DEG);
  // The arms swing against the legs: the right arm comes forward with the left leg. They hang from
  // the shoulder and lag the legs a little; the forearm lags the upper arm, the hand lags the
  // forearm. Going forward an arm swings in across the body and its elbow bends; going back it
  // swings straight and opens.
  const ca = Math.cos(TAU * (p - 0.05)), ce = Math.cos(TAU * (p - 0.12)), sh = Math.sin(TAU * (p - 0.1));
  const fwdR = Math.max(0, -ca), fwdL = Math.max(0, ca);
  setR(P, 'uarmR', -(3 - 19 * ca) * DEG, (5 + 4 * fwdR) * DEG, -0.10 + 0.05 * fwdR);
  setR(P, 'uarmL', -(4 + 15 * ca) * DEG, (-5 - 4 * fwdL) * DEG, 0.10 - 0.05 * fwdL);
  setR(P, 'farmR', -(12 + 22 * (0.5 - 0.5 * ce)) * DEG, 0, 0);
  setR(P, 'farmL', -(17 + 19 * (0.5 + 0.5 * ce)) * DEG, 0, 0);
  setR(P, 'handR', (-8 - 8 * sh) * DEG, 0, 0);
  setR(P, 'handL', (-9 + 6 * sh) * DEG, 0, 0);
  // The toes. Through late stance the ball of the foot bends by exactly as much as the heel has come
  // up, so the toes lie flat on the ground and stay where they are. Once the other heel is down
  // (double support, from 50%) they let go and the foot rolls off over its tip: with both feet
  // down, flat toes behind can't stay still against the heel in front, and they scrub. After toe-off
  // they come back straight, and they lift a little to meet the ground at heel strike.
  const W = fk(P);
  for (const [s, q] of [['R', p], ['L', (p + 0.5) % 1]]) {
    const m = W[B['foot' + s]];
    const pitch = Math.atan2(m[9], Math.hypot(m[8], m[10]));
    const flat = Math.max(0, -pitch) * smooth(0.26, 0.34, q) * (1 - smooth(0.48, 0.6, q));
    setR(P, 'toe' + s, -(flat + 6 * DEG * bump(q, 0.97, 0.05)), 0, 0);
  }
  return P;
}

// Standing about: weight on the right leg, the left relaxed, breathing, looking up and down the street.
// Both feet are on the floor (plant): the right under the hips, the left a little forward and out with its
// toe turned out, and the left hip dropped, so the left knee bends because the hip has come down over it.
const IDLE_FEET = { R: { x: -0.085, z: -0.01, turn: 7 }, L: { x: 0.12, z: 0.06, turn: 14 } };
// `planted` false leaves the legs straight and the root where it was, for a clip that plants them itself (the
// first plant would be thrown away: it rewrites every leg bone and the root).
function idlePose(p, planted = true) {
  const P = newPose();
  const s1 = Math.sin(TAU * p), s2 = Math.sin(2 * TAU * p + 0.7);
  setR(P, 'pelvis', 1 * DEG, 3 * DEG, -4.2 * DEG + 0.8 * DEG * s1);
  // the leg that's holding them up straight, or near it, and the hips over the middle of the foot rather than its ball
  if (planted) plant(P, IDLE_FEET, { weight: 0.24 + 0.03 * s1, dx: 0.004 * s1, dz: -0.02, give: 0.9988, soft: 0.003 });
  setR(P, 'spine', -1 * DEG + 0.8 * DEG * s1, -2 * DEG, 3.1 * DEG);
  setR(P, 'chest', 1.2 * DEG * Math.cos(TAU * p), -1 * DEG, 1.5 * DEG);
  setR(P, 'neck', 0, 8 * DEG * s1, 0);
  setR(P, 'head', 2 * DEG + 2 * DEG * s2, 16 * DEG * s1 + 5 * DEG * s2, -2 * DEG);
  setR(P, 'uarmR', (-2 + 1.5 * s1) * DEG, 0, -0.07);
  setR(P, 'uarmL', (-2 - 1.5 * s1) * DEG, 0, 0.07);
  setR(P, 'farmR', -10 * DEG, 0, 0);
  setR(P, 'farmL', -12 * DEG, 0, 0);
  setR(P, 'handR', -6 * DEG, 0, 0);
  setR(P, 'handL', -6 * DEG, 0, 0);
  return P;
}

// The hitcher: standing, right arm up, two waves a cycle.
function wavePose(p) {
  const P = idlePose(0.15 + 0.08 * Math.sin(TAU * p));
  zeroR(P, 'uarmR'); zeroR(P, 'farmR'); zeroR(P, 'handR');
  const w = Math.sin(2 * TAU * p);
  setR(P, 'uarmR', -0.30, 0, -2.25);
  setR(P, 'farmR', 0, 0, -0.85 + 0.40 * w);
  setR(P, 'handR', 0, 0, 0.15 * w);
  return P;
}

// ── Standing about with somebody, or with nothing to do. glass/street-life.js picks between these. ──
// Each starts from idle's legs and hips held near one phase, so the stance is the same person's, and
// re-poses the arms and head. The arm rotations are the walk's conventions: flexion about X is
// negative forward, the right arm's abduction is negative outward and the left's positive, and a
// twist about the upper arm's own Y turns the forearm across the body (positive for the right arm).
const ARMS = ['neck', 'head', 'uarmR', 'farmR', 'handR', 'uarmL', 'farmL', 'handL'];
function stance(p, planted = true) {
  const P = idlePose(0.25 + 0.06 * Math.sin(TAU * p), planted);
  for (const b of ARMS) zeroR(P, b);
  return P;
}

// Talking: the right hand does most of it, opening out on three beats a cycle, the left joins on
// the second, and the head nods on each and turns between the listeners.
function talkPose(p) {
  const P = stance(p);
  const beat = bump(p, 0.18, 0.06) + bump(p, 0.52, 0.05) + bump(p, 0.80, 0.07);
  const g = Math.sin(2 * TAU * p);
  setR(P, 'uarmR', (-16 - 10 * beat) * DEG, 14 * DEG, -0.14 - 0.10 * beat);
  setR(P, 'farmR', (-66 - 16 * g) * DEG, 0, 0);
  setR(P, 'handR', -12 * DEG, 0, (-8 - 18 * beat) * DEG);
  const two = bump(p, 0.52, 0.09);
  setR(P, 'uarmL', (-8 - 10 * two) * DEG, -10 * DEG, 0.09 + 0.06 * two);
  setR(P, 'farmL', (-30 - 34 * two - 5 * Math.sin(3 * TAU * p + 1.1)) * DEG, 0, 0);
  setR(P, 'handL', -8 * DEG, 0, 10 * two * DEG);
  setR(P, 'chest', 2.5 * beat * DEG, 3 * DEG * Math.sin(TAU * p), 0);
  setR(P, 'neck', 0, 7 * DEG * Math.sin(TAU * p), 0);
  setR(P, 'head', (2 + 6 * beat) * DEG, 9 * DEG * Math.sin(TAU * p + 0.6), 2.5 * DEG * g);
  return P;
}

// The arm angles in the next four were solved rather than eyeballed: a random search over each arm's
// four angles for a hand position (and an elbow position, so the elbows stay near the body), with the
// forearm kept clear of the coat and, folded, of the other forearm, and the upper arm's twist held
// under about 80°, past which the shoulder of the coat shows a corner. Hence the odd decimals.

// Listening: hands loosely together at the belt, weight shifting, a nod now and then.
function listenPose(p) {
  const P = idlePose(p);
  for (const b of ARMS) zeroR(P, b);
  const nod = bump(p, 0.30, 0.04) + 0.7 * bump(p, 0.37, 0.035) + bump(p, 0.78, 0.05);
  setR(P, 'uarmR', -10.4 * DEG, 59.7 * DEG, -0.171);
  setR(P, 'farmR', -68.5 * DEG, 0, 0);
  setR(P, 'handR', -10 * DEG, 0, 0);
  setR(P, 'uarmL', -15.2 * DEG, -64.4 * DEG, 0.168);
  setR(P, 'farmL', -63.3 * DEG, 0, 0);
  setR(P, 'handL', -10 * DEG, 0, 0);
  setR(P, 'neck', 2 * DEG, 4 * DEG * Math.sin(TAU * p), 0);
  setR(P, 'head', (3 + 9 * nod) * DEG, 6 * DEG * Math.sin(TAU * p + 2.0), -3 * DEG * Math.sin(TAU * p));
  return P;
}

// Waiting: arms folded, the left over the right, looking up and down the street.
function waitPose(p) {
  const P = stance(p);
  setR(P, 'uarmR', -26.2 * DEG, 80.0 * DEG, 0.043);
  setR(P, 'farmR', -74.0 * DEG, 0, 0);
  setR(P, 'uarmL', -39.2 * DEG, -77.7 * DEG, -0.019);
  setR(P, 'farmL', -88.9 * DEG, 0, 0);
  setR(P, 'handR', 0, 0, 8 * DEG);
  setR(P, 'handL', 0, 0, -8 * DEG);
  const look = Math.sin(TAU * p);
  setR(P, 'neck', 0, 10 * DEG * look, 0);
  setR(P, 'head', 1 * DEG, 24 * DEG * look + 4 * DEG * Math.sin(2 * TAU * p), 0);
  return P;
}

// On the phone: both hands up in front of the chest, head down, glancing up once a cycle.
function phonePose(p) {
  const P = stance(p);
  const up = bump(p, 0.70, 0.07);
  setR(P, 'uarmR', -20 * DEG, 34 * DEG, -0.04);
  setR(P, 'farmR', (-84 + 3 * Math.sin(4 * TAU * p)) * DEG, 0, 0);
  setR(P, 'handR', -14 * DEG, 0, 10 * DEG);
  setR(P, 'uarmL', -18 * DEG, -30 * DEG, 0.04);
  setR(P, 'farmL', -80 * DEG, 0, 0);
  setR(P, 'handL', -14 * DEG, 0, -10 * DEG);
  setR(P, 'neck', (10 - 7 * up) * DEG, 0, 0);
  setR(P, 'head', (24 - 20 * up) * DEG, 14 * DEG * up * Math.sin(TAU * p * 2), 0);
  return P;
}

// Smoking: the left forearm across the waist holding the right elbow, the right hand coming up to
// the mouth once a cycle, held there, and back down; the head lifts a little as they let it out.
function smokePose(p) {
  const P = stance(p);
  // 0 down, 1 at the mouth: up over 0.10 to 0.24, held to 0.40, down by 0.54.
  const lift = smooth(0.10, 0.24, p) * (1 - smooth(0.40, 0.54, p));
  const out = bump(p, 0.62, 0.06);
  const mix = (a, b) => a + (b - a) * lift;
  setR(P, 'uarmL', -42.3 * DEG, -110.8 * DEG, -0.233);
  setR(P, 'farmL', -64.1 * DEG, 0, 0);
  setR(P, 'handL', 0, 0, -6 * DEG);
  setR(P, 'uarmR', mix(-16.0, -76.1) * DEG, mix(30.2, 71.5) * DEG, mix(0.010, 0.629));
  setR(P, 'farmR', mix(-104.6, -110.0) * DEG, 0, 0);
  setR(P, 'handR', mix(-20, -27.4) * DEG, 0, 6 * DEG);
  setR(P, 'neck', 0, 5 * DEG * Math.sin(TAU * p), 0);
  setR(P, 'head', (2 - 3 * lift - 9 * out) * DEG, (-6 * lift + 8 * Math.sin(TAU * p + 1.4)) * DEG, 0);
  return P;
}

// Leaning back on a wall. The wall is behind them (the clip faces +Z, out to the road), and glass/street-life.js
// stands them LEAN.wall metres in front of it. The hips go back and the trunk tips back until the shoulders are on
// it; the weight is on the right foot, planted out in front. `up` puts the left foot flat on the wall behind, the
// knee forward, the way somebody settles in for a smoke; otherwise both feet are out in front, a little apart.
// The arms, neck and head are another clip's (takeArms): the cigarette going, or folded.
export const LEAN = { wall: 0.3, back: 8, dz: -0.27 };
function leanBody(p, up) {
  const P = newPose(), s1 = Math.sin(TAU * p);
  setR(P, 'pelvis', -4 * DEG, 4 * DEG, -2.5 * DEG + 0.6 * DEG * s1);
  const R = { x: -0.1, z: 0.19, turn: 12 };
  if (up) {
    // the left leg up: the knee forward, the shin back from it to the wall a little under knee height, and the foot
    // pitched toes down so its sole is flat on the wall (the pelvis's tilt, the thigh and the shin come to 74°)
    setR(P, 'thighL', -40 * DEG, -12 * DEG, 3 * DEG);
    setR(P, 'shinL', 118 * DEG, 0, 0);
    setR(P, 'footL', 16 * DEG, 0, 0);
    plant(P, { R, L: { air: true } }, { weight: 0, dz: LEAN.dz + 0.004 * s1 });
  } else {
    plant(P, { R, L: { x: 0.11, z: 0.21, turn: 16 } }, { weight: 0.42 + 0.04 * s1, dz: LEAN.dz - 0.01 + 0.004 * s1 });
  }
  setR(P, 'spine', -LEAN.back * DEG + 0.5 * DEG * s1, -3 * DEG, 1.5 * DEG);
  setR(P, 'chest', -2 * DEG + 0.8 * DEG * Math.cos(TAU * p), -2 * DEG, 1 * DEG);
  return P;
}
// With a cigarette going: smokePose's arms and head over the lean, the head brought forward off the wall a little.
function leanSmokePose(p) {
  const P = takeArms(leanBody(p, true), smokePose(p));
  setR(P, 'neck', 5 * DEG, 0, 0);
  return P;
}
// Arms folded, both feet out in front.
function leanWallPose(p) {
  const P = takeArms(leanBody(p, false), waitPose(p));
  setR(P, 'neck', 5 * DEG, 0, 0);
  return P;
}

// ── A street dealer at his spot (docs/proposals/street-dealers.md). ──
// One long loop of somebody who isn't waiting for a bus. Each tell is small and on its own could be anyone; together
// they're a man minding the street. Hands in his pockets most of the time. Times are in seconds into DEALER_DUR so
// the beats keep their real lengths whatever the cycle is.
//   - glances: a quick turn of the head along the street, eyes first, held a moment, back slower than it went. The
//     second one is a double-take, the other way, shorter. Nobody idle looks round that fast.
//   - the bag: the right hand comes out and pats the bum bag twice, the head dipping to it, then straight back up.
//   - a scan: a slow look one way and on round the other, the chest going with it.
//   - the phone: out, a look down at it, a look up the street in the middle of reading, a thumb, and away again.
//   - settling: a shrug of the shoulders into the coat, and a sniff.
const DEALER_DUR = 32;
// 0..1 then back: in over `a` seconds, held `h`, out over `o`, starting at `s` seconds.
function beat(p, s, a, h, o) {
  const t = ((p * DEALER_DUR - s) % DEALER_DUR + DEALER_DUR) % DEALER_DUR;
  if (t < a) return smooth(0, 1, t / a);
  if (t < a + h) return 1;
  if (t < a + h + o) return 1 - smooth(0, 1, (t - a - h) / o);
  return 0;
}
// The dealer's arms, neck, head and shoulders, laid over whichever body (leaning or standing).
function dealerUpper(P, p) {
  const s1 = Math.sin(TAU * p * 3), s2 = Math.sin(TAU * p * 5 + 1.3);
  // glances: [start, sign, size]; a double-take after the first; the eyes lead, so the neck starts a touch after the head
  const glance = 1.0 * beat(p, 3.0, 0.22, 0.7, 0.55) - 0.6 * beat(p, 4.3, 0.18, 0.35, 0.45)
    - 0.85 * beat(p, 13.5, 0.25, 0.9, 0.6) + 0.7 * beat(p, 26.2, 0.2, 0.6, 0.5);
  const neckG = 1.0 * beat(p, 3.06, 0.24, 0.66, 0.55) - 0.6 * beat(p, 4.36, 0.2, 0.3, 0.45)
    - 0.85 * beat(p, 13.56, 0.27, 0.86, 0.6) + 0.7 * beat(p, 26.26, 0.22, 0.56, 0.5);
  // the slow scan: round one way, then the other, over about four seconds
  const sc = (t) => beat(p, t, 1.1, 0.4, 0.9);
  const scan = sc(17.5) - sc(19.4);
  // the bag: hand out of the pocket to the belt front and two pats
  const bag = beat(p, 9.0, 0.45, 1.0, 0.5), pat = bag * (bump(p, (9.6) / DEALER_DUR, 0.006) + bump(p, (9.95) / DEALER_DUR, 0.006));
  // the phone: out, read, a look up in the middle, back to reading, away
  const ph = beat(p, 21.5, 0.6, 3.6, 0.6), up = ph * beat(p, 23.1, 0.18, 0.5, 0.3);
  const thumb = ph * Math.max(0, Math.sin(TAU * p * DEALER_DUR * 1.7));
  // settling: the shoulders up into the coat and down, and a sniff
  const shrug = beat(p, 29.0, 0.35, 0.15, 0.5), sniff = beat(p, 11.8, 0.12, 0.08, 0.2);
  // the arms
  armTo(P, 'L', 'pocketL');
  if (ph > 0) armTo(P, 'R', 'pocketR', 'phoneR', ph);
  else armTo(P, 'R', 'pocketR', 'claspR', bag);
  setR(P, 'handR', -8 * DEG * pat + 3 * DEG * thumb, 0, 0);
  setR(P, 'uarmR', 0, 0, -0.03 * pat);
  // the shoulders into the coat
  setR(P, 'chest', (-1.5 * shrug) * DEG, (6 * glance + 9 * scan) * DEG, 0);
  setR(P, 'uarmL', 0, 0, 0.05 * shrug);
  setR(P, 'uarmR', 0, 0, -0.05 * shrug);
  // the head: chin a little down by habit, a slow drift, the glances and the scan on top, down to the bag and the phone
  const yaw = 4 * s1 + 2 * s2 + 38 * glance + 30 * scan;
  const down = 6 + 16 * beat(p, 9.0, 0.35, 1.1, 0.4) + 22 * (ph - up) - 6 * up + 5 * sniff;
  setR(P, 'neck', (4 + 0.4 * down) * DEG, (6 * s1 + 18 * neckG + 14 * scan) * DEG, 0);
  setR(P, 'head', (down * 0.6 - 4 * sniff) * DEG, yaw * DEG, (1.5 * s2 - 3 * glance) * DEG);
  return P;
}
// Leaning on a wall, the left foot up on it, the heel of the free foot tapping now and then.
function dealerLeanPose(p) {
  const P = leanBody(p, true);
  for (const b of ARMS) zeroR(P, b);
  dealerUpper(P, p);
  setR(P, 'footL', 6 * DEG * (bump(p, 7.1 / DEALER_DUR, 0.004) + bump(p, 7.5 / DEALER_DUR, 0.004) + bump(p, 7.9 / DEALER_DUR, 0.004)), 0, 0);
  setR(P, 'neck', 5 * DEG, 0, 0);
  return P;
}
// Standing where there's no wall: the weight on the right leg, the left loose, and once a cycle the weight across
// onto the left and back, slowly, as somebody does who's been stood there an hour.
function dealerStandPose(p) {
  const P = idlePose(0.25 + 0.04 * Math.sin(TAU * p), false);
  const swap = beat(p, 14.5, 1.6, 6, 1.8);
  // the hip drops on the side the weight leaves, before the feet are planted, so the plant keeps both soles down
  setR(P, 'pelvis', 0, 0, 4 * swap * DEG);
  plant(P, IDLE_FEET, { weight: 0.28 + 0.4 * swap + 0.02 * Math.sin(TAU * p * 4), dx: 0.004 * Math.sin(TAU * p * 4) });
  for (const b of ARMS) zeroR(P, b);
  return dealerUpper(P, p);
}

// Walking with a cigarette going: the walk's legs and left arm, four strides to a cycle, the right forearm carried
// up a little with the cigarette in it, and once a cycle the hand up to the mouth for a drag on the move and down
// again. Four strides, because a drag every stride would be a chain-smoker's; its stride is four of the walk's
// (actorStrideM), so the feet still cover the ground the figure does.
const WALK_SMOKE_STRIDES = 4;
function walkSmokePose(p) {
  const q = (p * WALK_SMOKE_STRIDES) % 1, P = walkPose(q);
  const lift = smooth(0.30, 0.40, p) * (1 - smooth(0.54, 0.64, p)), out = bump(p, 0.72, 0.05);
  const ca = Math.cos(TAU * (q - 0.05)), mix = (a, b) => a + (b - a) * lift;
  for (const b of ['uarmR', 'farmR', 'handR']) zeroR(P, b);
  // carried: a small swing, the elbow bent so the cigarette's held out in front of the hip
  setR(P, 'uarmR', mix(-(6 - 8 * ca), -76.1) * DEG, mix(14, 71.5) * DEG, mix(-0.08, 0.629));
  setR(P, 'farmR', mix(-62, -110.0) * DEG, 0, 0);
  setR(P, 'handR', mix(-24, -27.4) * DEG, 0, 6 * DEG);
  setR(P, 'head', -6 * DEG * out, -4 * DEG * lift, 0);
  return P;
}

// ── Taking something, at home. Room Stage only: they're posed on the CPU and never baked, so these
// cost the street nothing. The name is the drug's flags.taken (plugins/npc-drugs); 'smoke' is the
// clip above, and 'prep' is the measuring out before any of them.
// The right hand from the waist (0) to the mouth (1), as smokePose takes it there.
function handToMouth(P, k) {
  const mix = (a, b) => a + (b - a) * k;
  setR(P, 'uarmR', mix(-16.0, -76.1) * DEG, mix(30.2, 71.5) * DEG, mix(0.010, 0.629));
  setR(P, 'farmR', mix(-104.6, -110.0) * DEG, 0, 0);
  setR(P, 'handR', mix(-20, -27.4) * DEG, 0, 6 * DEG);
}
function leftAcrossWaist(P) {
  setR(P, 'uarmL', -42.3 * DEG, -110.8 * DEG, -0.233);
  setR(P, 'farmL', -64.1 * DEG, 0, 0);
  setR(P, 'handL', 0, 0, -6 * DEG);
}
// Measuring it out: both hands low in front, busy, and the head down over them.
function prepPose(p) {
  const P = stance(p), w = Math.sin(6 * TAU * p), up = bump(p, 0.55, 0.05);
  setR(P, 'uarmR', -14 * DEG, 30 * DEG, -0.04);
  setR(P, 'farmR', (-70 + 5 * w) * DEG, 0, 0);
  setR(P, 'handR', (-10 + 8 * w) * DEG, 0, 10 * DEG);
  setR(P, 'uarmL', -12 * DEG, -28 * DEG, 0.04);
  setR(P, 'farmL', -72 * DEG, 0, 0);
  setR(P, 'handL', -14 * DEG, 0, -10 * DEG);
  setR(P, 'neck', (14 - 10 * up) * DEG, 0, 0);
  setR(P, 'head', (26 - 22 * up) * DEG, 16 * DEG * up, 0);
  return P;
}
// A line off the back of the left hand: it comes up under the face, the head goes down to it, one
// hard sniff, and the head snaps back with the right hand pinching the nose.
function snortPose(p) {
  const P = stance(p);
  const up = smooth(0.06, 0.22, p) * (1 - smooth(0.46, 0.60, p));
  const down = smooth(0.20, 0.32, p) * (1 - smooth(0.42, 0.48, p));
  const pinch = smooth(0.46, 0.56, p) * (1 - smooth(0.76, 0.90, p));
  const back = smooth(0.42, 0.50, p) * (1 - smooth(0.70, 0.92, p));
  const mix = (a, b, k) => a + (b - a) * k;
  // the left hand to under the nose, as handToMouth takes the right, and the right from hanging
  setR(P, 'uarmL', mix(-12, -68, up) * DEG, mix(-18, -66, up) * DEG, mix(0, -0.55, up));
  setR(P, 'farmL', mix(-30, -112, up) * DEG, 0, 0);
  setR(P, 'handL', -24 * DEG * up, 0, -6 * DEG);
  setR(P, 'uarmR', mix(-8, -76.1, pinch) * DEG, mix(12, 71.5, pinch) * DEG, mix(0, 0.629, pinch));
  setR(P, 'farmR', mix(-24, -110, pinch) * DEG, 0, 0);
  setR(P, 'handR', -27.4 * DEG * pinch, 0, 6 * DEG);
  setR(P, 'chest', 8 * DEG * down, 0, 0);
  setR(P, 'neck', (16 * down - 8 * back) * DEG, 0, 0);
  setR(P, 'head', (24 * down - 18 * back) * DEG, 5 * DEG * back * Math.sin(5 * TAU * p), 0);
  return P;
}
// A needle: the left arm held out with its inside up, the right hand across to the elbow, the head
// bent to it, a long still press, then the left arm comes in slowly and the head goes back.
function injectPose(p) {
  const P = stance(p);
  const out = smooth(0.06, 0.20, p) * (1 - smooth(0.62, 0.80, p));
  const push = smooth(0.18, 0.30, p) * (1 - smooth(0.54, 0.64, p));
  const nod = smooth(0.62, 0.76, p) * (1 - smooth(0.90, 1, p));
  const mix = (a, b, k) => a + (b - a) * k;
  setR(P, 'uarmL', mix(-8, -30, out) * DEG, mix(-10, -28, out) * DEG, 0.04);
  setR(P, 'farmL', mix(-16, -62, out) * DEG, 0, 0);
  setR(P, 'handL', 12 * DEG * out, 0, 0);
  setR(P, 'uarmR', mix(-10, -30, push) * DEG, mix(16, 58, push) * DEG, mix(0, 0.1, push));
  setR(P, 'farmR', mix(-24, -98, push) * DEG, 0, 0);
  setR(P, 'handR', -14 * DEG * push, 0, 0);
  setR(P, 'neck', (14 * out - 6 * nod) * DEG, 0, 0);
  setR(P, 'head', (22 * out - 12 * nod) * DEG, -14 * DEG * out, 0);
  return P;
}
// A pill or a tab: hand to the mouth quickly, head back to get it down, a swallow, and done.
function swallowPose(p) {
  const P = stance(p);
  const lift = smooth(0.12, 0.26, p) * (1 - smooth(0.40, 0.54, p));
  const back = smooth(0.30, 0.40, p) * (1 - smooth(0.58, 0.72, p));
  leftAcrossWaist(P);
  handToMouth(P, lift);
  setR(P, 'neck', -8 * DEG * back, 0, 0);
  setR(P, 'head', (-20 * back + 4 * bump(p, 0.52, 0.03)) * DEG, 0, 0);
  return P;
}
// Off a rag, a can or a bulb: both hands to the face, one long breath in with the chest rising and
// the head going back, held, then a sway as it lands.
function huffPose(p) {
  const P = stance(p);
  const lift = smooth(0.08, 0.22, p) * (1 - smooth(0.56, 0.70, p));
  const breath = smooth(0.22, 0.50, p) * (1 - smooth(0.56, 0.66, p));
  const sway = smooth(0.60, 0.72, p) * (1 - smooth(0.90, 1, p));
  const mix = (a, b) => a + (b - a) * lift;
  handToMouth(P, lift);
  setR(P, 'uarmL', mix(-16.0, -76.1) * DEG, -mix(30.2, 71.5) * DEG, -mix(0.010, 0.629));
  setR(P, 'farmL', mix(-104.6, -110.0) * DEG, 0, 0);
  setR(P, 'handL', mix(-20, -27.4) * DEG, 0, -6 * DEG);
  setR(P, 'chest', -6 * DEG * breath, 3 * DEG * sway * Math.sin(2 * TAU * p), 0);
  setR(P, 'neck', -6 * DEG * breath, 0, 0);
  setR(P, 'head', (-14 * breath + 6 * sway) * DEG, 10 * DEG * sway * Math.sin(2 * TAU * p), 5 * DEG * sway);
  return P;
}
// A glass or a bottle: to the mouth and tipped back in two swallows, then down again with a breath.
function drinkPose(p) {
  const P = stance(p);
  const lift = smooth(0.10, 0.24, p) * (1 - smooth(0.60, 0.74, p));
  const tip = smooth(0.22, 0.34, p) * (1 - smooth(0.56, 0.66, p));
  leftAcrossWaist(P);
  handToMouth(P, lift);
  setR(P, 'handR', (-27.4 * lift - 16 * tip) * DEG, 0, 6 * DEG);
  setR(P, 'neck', -10 * DEG * tip, 0, 0);
  setR(P, 'head', (-22 * tip + 3 * Math.sin(4 * TAU * p) * tip + 6 * bump(p, 0.80, 0.05)) * DEG, 0, 0);
  return P;
}

// ── In a seat. The Coliseum's fans from the air (windshield.js parkFigures). ──
// Sitting: thighs out level and shins straight down, so the bake's lowest point (the feet) puts the
// seat about half a metre up; hands on the lap, and the head following the play.
function sitBody() {
  const P = newPose();
  P.root[1] = -0.44;
  for (const sd of ['L', 'R']) {
    setR(P, 'thigh' + sd, -88 * DEG, 0, sd === 'L' ? 4 * DEG : -4 * DEG);
    setR(P, 'shin' + sd, 86 * DEG, 0, 0);
  }
  setR(P, 'spine', 4 * DEG, 0, 0);
  return P;
}
function sitPose(p) {
  const P = sitBody();
  setR(P, 'chest', 2 * DEG * Math.cos(TAU * p), 0, 0);
  setR(P, 'head', 4 * DEG, 22 * DEG * Math.sin(TAU * p), 0);
  armTo(P, 'L', 'lapL'); armTo(P, 'R', 'lapR');
  return P;
}
// Up and cheering: both arms over the head, pumping twice a cycle, and a bounce on the toes.
function cheerPose(p) {
  const P = idlePose(0.25);
  for (const b of ARMS) zeroR(P, b);
  const w = Math.sin(2 * TAU * p);
  P.root[1] = 0.03 * Math.max(0, w);
  setR(P, 'uarmR', -0.25, 0, -2.6 + 0.25 * w); setR(P, 'uarmL', -0.25, 0, 2.6 - 0.25 * w);
  // (the elbows bend as the arms come down and drive straight as they go up: held still, the arms went up and down as sticks)
  setR(P, 'farmR', -0.42 - 0.3 * w, 0, -0.12); setR(P, 'farmL', -0.42 - 0.3 * w, 0, 0.12);
  setR(P, 'head', -10 * DEG, 0, 0);
  return P;
}

// ── Solved arms. Each is a random search for a wrist, an elbow and a fingertip against the skeleton, as
// the four above were: [flexion deg, twist deg, abduction rad, elbow deg, wrist flexion deg, wrist abduction deg].
const ARM_AT = {
  hangL: [-2, 0, 0.07, -12, -6, 0], hangR: [-2, 0, -0.07, -10, -6, 0],
  lapL: [7.1, -26.8, 0.211, -91.1, -3.8, 4.5], lapR: [6.9, 27, -0.212, -91.1, -2.9, -5.7],
  claspL: [-1.7, -37.1, 0.123, -89.4, 2.3, -18.8], claspR: [-1, 34.6, -0.13, -86.3, -4.6, 19],
  leanL: [-19.6, -15.2, -0.068, -92.8, 17.7, -33.3], leanR: [-19.7, 15.4, 0.065, -92.7, 16.9, 33.2],
  hipL: [14.6, -66.9, 0.776, -92.2, -4.4, 15], hipR: [15.3, 66.5, -0.784, -95.3, -0.5, -14.8],
  pocketL: [9, -56.6, 0.387, -61.8, 23, -22.2], pocketR: [10.3, 55.6, -0.397, -65.1, 28.4, 21.2],
  behindL: [27.7, -88.7, 0.354, -76, -25.3, -9.7], behindR: [27.1, 87.7, -0.293, -68.9, -46, 21.6],
  scratchR: [-155.3, 65.4, 0.508, -125.4, 49, 14.3], neckR: [-180.5, 59.3, 0.375, -133.3, 9.4, 24.3],
  watchL: [-30.2, -32.9, 0.129, -101.3, -2, -31.3],
  // the right hand at the mouth is handToMouth's end; the rest were searched from it for a hand centred just off
  // the forehead, either side of the mouth, and at the collar
  mouthR: [-76.1, 71.5, 0.629, -110, -27.4, 6], browR: [-108.3, 28.1, -0.036, -86.8, -27.4, 6],
  collarR: [-54.5, 44.4, -0.075, -126.8, -8, 0], cupL: [-61.6, -52.6, -0.51, -114.3, -10, 0], cupR: [-61.6, 52.6, 0.51, -114.3, -10, 0],
  // the right hand up in front of the chest with a phone in it (phonePose's right arm)
  phoneR: [-20, 34, -0.04, -84, -14, 10],
};
// An arm k of the way from one solved place to another.
function armTo(P, side, a, b = a, k = 1) {
  const v = ARM_AT[a].map((x, i) => x + (ARM_AT[b][i] - x) * k);
  setR(P, 'uarm' + side, v[0] * DEG, v[1] * DEG, v[2]);
  setR(P, 'farm' + side, v[3] * DEG, 0, 0);
  setR(P, 'hand' + side, v[4] * DEG, 0, v[5] * DEG);
}
// A pose seen in a mirror: a person's other way of standing.
function mirrored(P) {
  const Q = newPose(), other = (n) => n.replace(/^(uarm|farm|hand|thigh|shin|foot|toe)([LR])$/, (m, a, s) => a + (s === 'L' ? 'R' : 'L'));
  for (let i = 0; i < BONES.length; i++) { const j = B[other(BONES[i][0])]; Q.r[j * 3] = P.r[i * 3]; Q.r[j * 3 + 1] = -P.r[i * 3 + 1]; Q.r[j * 3 + 2] = -P.r[i * 3 + 2]; }
  Q.root = [-P.root[0], P.root[1], P.root[2]];
  return Q;
}
// How much of a gesture is on at phase p: on over the first fifth of a slot, off over the last.
const held = (p, a = 0.1, b = 0.8) => smooth(a, a + 0.14, p) * (1 - smooth(b, b + 0.14, p));
// The last thing done in a slot, off by its end: held() takes 0.14 to let go, so a `b` past 0.86 was still on when the
// clip came round again and the arm snapped home.
const heldOut = (p, a) => smooth(a, a + 0.12, p) * (1 - smooth(0.9, 1, p));

// ── Standing about in a room, one at a time for a slot each: gl/room-people.js picks (ACTOR_IDLES). ──
// Weight over on the other foot, and back.
function idleShiftPose(p) {
  const A = idlePose(p), Bm = mirrored(idlePose(p)), k = held(p, 0.05, 0.75), P = newPose();
  for (let i = 0; i < P.r.length; i++) P.r[i] = A.r[i] + (Bm.r[i] - A.r[i]) * k;
  // the feet stay where they are and the weight goes across onto the other one; mirroring the stance would slide
  // both feet across the floor
  return plant(P, IDLE_FEET, { weight: mixN(0.28, 0.72, k) + 0.03 * Math.sin(TAU * p), dx: 0.004 * Math.sin(TAU * p) });
}
// Looking over one shoulder, then the other, the chest going with it.
function idleLookPose(p) {
  const P = stance(p), a = held(p, 0.08, 0.38), b = held(p, 0.5, 0.78), turn = a - b;
  armTo(P, 'L', 'hangL'); armTo(P, 'R', 'hangR');
  setR(P, 'chest', 0, 12 * DEG * turn, 0);
  setR(P, 'neck', 0, 18 * DEG * turn, 0);
  setR(P, 'head', 2 * DEG, 30 * DEG * turn, 0);
  return P;
}
function hipPose(p) {
  const P = stance(p), s = Math.sin(TAU * p);
  armTo(P, 'L', 'hipL'); armTo(P, 'R', 'hangR');
  setR(P, 'chest', 0, -4 * DEG, -1.5 * DEG);
  setR(P, 'neck', 0, 6 * DEG * s, 0);
  setR(P, 'head', 1 * DEG, 14 * DEG * s, 2 * DEG);
  return P;
}
const hipRPose = (p) => mirrored(hipPose(p));
// ── More ways of standing about. Each is the idle's own stance with something done over it for part of a slot. ──
// Both hands on the hips, the chest out, looking the place over.
function hipsPose(p) {
  const P = stance(p), s = Math.sin(TAU * p), k = held(p, 0.06, 0.8);
  armTo(P, 'L', 'hangL', 'hipL', k); armTo(P, 'R', 'hangR', 'hipR', k);
  setR(P, 'spine', -2 * DEG * k, 0, 0);
  setR(P, 'chest', -3 * DEG * k, 5 * DEG * s * k, 0);
  setR(P, 'neck', 0, 8 * DEG * s, 0);
  setR(P, 'head', -2 * DEG * k, 16 * DEG * s, 0);
  return P;
}
// Head back, looking up at whatever's up there, and round at it.
function lookUpPose(p) {
  const P = stance(p), k = held(p, 0.1, 0.6), s = Math.sin(2 * TAU * p);
  armTo(P, 'L', 'hangL'); armTo(P, 'R', 'hangR');
  setR(P, 'spine', -3 * DEG * k, 0, 0);
  setR(P, 'chest', -4 * DEG * k, 4 * DEG * s * k, 0);
  setR(P, 'neck', -10 * DEG * k, 6 * DEG * s * k, 0);
  setR(P, 'head', -16 * DEG * k, 10 * DEG * s * k, 2 * DEG * k);
  return P;
}
// A cough into the fist, twice (ROOM_CLIPS' face opens the mouth on each).
const idleCoughK = (p) => bump(p, 0.3, 0.035) + bump(p, 0.42, 0.035);
function idleCoughPose(p) {
  const P = stance(p), k = held(p, 0.16, 0.5), c = idleCoughK(p);
  armTo(P, 'L', 'hangL'); armTo(P, 'R', 'hangR', 'mouthR', k);
  setR(P, 'spine', 5 * DEG * c, 0, 0);
  setR(P, 'chest', (3 * k + 7 * c) * DEG, 0, 0);
  setR(P, 'neck', 5 * DEG * k, 0, 0);
  setR(P, 'head', (8 * k + 8 * c) * DEG, -4 * DEG * k, 0);
  return P;
}
// The back of the hand drawn across the forehead.
function idleWipePose(p) {
  const P = stance(p), k = held(p, 0.14, 0.46), sweep = smooth(0.2, 0.42, p);
  // (the hand goes to between the mouth's place and the brow's and slides across from there: all the way to the
  // brow's, which was found for a seated lean, a standing arm put the fist over the head)
  const to = ARM_AT.mouthR.map((x, i) => x + (ARM_AT.browR[i] - x) * (0.45 + 0.15 * sweep)), v = ARM_AT.hangR.map((x, i) => x + (to[i] - x) * k);
  armTo(P, 'L', 'hangL');
  setR(P, 'uarmR', v[0] * DEG, v[1] * DEG, v[2]); setR(P, 'farmR', v[3] * DEG, 0, 0); setR(P, 'handR', v[4] * DEG, 0, v[5] * DEG);
  setR(P, 'neck', -4 * DEG * k, 0, 0);
  setR(P, 'head', -8 * DEG * k, (6 - 12 * sweep) * DEG * k, 3 * DEG * k);
  return P;
}
// Two fingers in the collar, the chin up and round to ease the neck.
function collarPose(p) {
  const P = stance(p), k = held(p, 0.12, 0.58), s = Math.sin(3 * TAU * p);
  armTo(P, 'L', 'hangL'); armTo(P, 'R', 'hangR', 'collarR', k);
  setR(P, 'neck', -6 * DEG * k, 8 * DEG * s * k, 0);
  setR(P, 'head', -8 * DEG * k, 12 * DEG * s * k, 4 * DEG * s * k);
  return P;
}
// Hands clasped in front, waiting politely, a slow look each way.
function claspPose(p) {
  const P = stance(p), s = Math.sin(TAU * p), k = held(p, 0.04, 0.84);
  armTo(P, 'L', 'hangL', 'claspL', k); armTo(P, 'R', 'hangR', 'claspR', k);
  setR(P, 'chest', 1 * DEG, 0, 0);
  setR(P, 'neck', 0, 6 * DEG * s, 0);
  setR(P, 'head', 3 * DEG, 14 * DEG * s, 0);
  return P;
}
// A shrug at nobody: the hands turn out, the head tips, and it's gone.
function idleShrugPose(p) {
  const P = stance(p), k = held(p, 0.3, 0.42), s = Math.sin(TAU * p);
  armTo(P, 'L', 'hangL'); armTo(P, 'R', 'hangR');
  setR(P, 'uarmL', -6 * DEG * k, 0, 0.22 * k); setR(P, 'uarmR', -6 * DEG * k, 0, -0.22 * k);
  setR(P, 'farmL', -48 * DEG * k, 0, 0); setR(P, 'farmR', -48 * DEG * k, 0, 0);
  setR(P, 'handL', -20 * DEG * k, 0, -30 * DEG * k); setR(P, 'handR', -20 * DEG * k, 0, 30 * DEG * k);
  setR(P, 'chest', -2 * DEG * k, 0, 0);
  setR(P, 'neck', 0, 5 * DEG * s, 0);
  setR(P, 'head', 2 * DEG * k, 10 * DEG * s, 7 * DEG * k);
  return P;
}
// Bored: the arms swung forward and back together, loose, the hands nearly meeting in front.
function swingPose(p) {
  const P = stance(p), k = held(p, 0.08, 0.78), s = Math.sin(5 * TAU * p), f = Math.max(0, s);
  armTo(P, 'L', 'hangL'); armTo(P, 'R', 'hangR');
  setR(P, 'uarmL', -22 * DEG * s * k, -10 * DEG * f * k, 0); setR(P, 'uarmR', -22 * DEG * s * k, 10 * DEG * f * k, 0);
  setR(P, 'farmL', -14 * DEG * f * k, 0, 0); setR(P, 'farmR', -14 * DEG * f * k, 0, 0);
  setR(P, 'head', 3 * DEG, 10 * DEG * Math.sin(TAU * p), 0);
  return P;
}
// The weight from one foot to the other and back, slowly, without settling on either.
function swayPose(p) {
  const P = idlePose(p), s = Math.sin(2 * TAU * p);
  for (const b of ARMS) zeroR(P, b);
  armTo(P, 'L', 'hangL'); armTo(P, 'R', 'hangR');
  setR(P, 'chest', 0, 0, -1.5 * DEG * s);
  setR(P, 'head', 1 * DEG, 8 * DEG * Math.sin(TAU * p), 1 * DEG * s);
  return plant(P, IDLE_FEET, { weight: 0.5 + 0.2 * s });
}
function pocketsPose(p) {
  const P = idlePose(p);
  for (const b of ARMS) zeroR(P, b);
  armTo(P, 'L', 'pocketL'); armTo(P, 'R', 'pocketR');
  const s = Math.sin(TAU * p);
  setR(P, 'neck', 0, 5 * DEG * s, 0);
  setR(P, 'head', (2 + 2 * Math.sin(2 * TAU * p)) * DEG, 12 * DEG * s, 0);
  return P;
}
// Hands behind the back, chest out, rocking a little onto the toes.
function behindPose(p) {
  const P = stance(p), r = Math.max(0, Math.sin(2 * TAU * p));
  armTo(P, 'L', 'behindL'); armTo(P, 'R', 'behindR');
  P.root[1] += 0.008 * r;
  setR(P, 'chest', -3 * DEG, 0, 0);
  setR(P, 'head', -1 * DEG, 10 * DEG * Math.sin(TAU * p), 0);
  return P;
}
function scratchPose(p) {
  const P = stance(p), k = held(p, 0.1, 0.62), w = k * Math.sin(p * TAU * 11);
  armTo(P, 'L', 'hangL'); armTo(P, 'R', 'hangR', 'scratchR', k);
  setR(P, 'handR', 8 * DEG * w, 0, 5 * DEG * w);
  setR(P, 'head', 6 * DEG * k, -6 * DEG * k, -7 * DEG * k);
  return P;
}
// A stiff neck: the hand up to it, the head rolled over.
function neckPose(p) {
  const P = stance(p), k = held(p, 0.1, 0.66), r = k * Math.sin(p * TAU * 2.5);
  armTo(P, 'L', 'hangL'); armTo(P, 'R', 'hangR', 'neckR', k);
  setR(P, 'neck', 5 * DEG * k, 0, 6 * DEG * r);
  setR(P, 'head', 8 * DEG * k, 6 * DEG * r, 8 * DEG * r);
  return P;
}
// A look at the wrist, a look up, and the arm down.
function watchPose(p) {
  const P = stance(p), k = held(p, 0.12, 0.56), look = smooth(0.14, 0.24, p) * (1 - smooth(0.44, 0.52, p));
  armTo(P, 'L', 'hangL', 'watchL', k); armTo(P, 'R', 'hangR');
  setR(P, 'chest', 2 * DEG * look, 4 * DEG * k, 0);
  setR(P, 'neck', 7 * DEG * look, 5 * DEG * look, 0);
  setR(P, 'head', 15 * DEG * look, 9 * DEG * look, 0);
  return P;
}
// Both arms up and the back arched, up on the toes for it.
function stretchPose(p) {
  const P = stance(p), k = held(p, 0.1, 0.5), m = (a, b) => a + (b - a) * k;
  // reached up all the way, near enough straight, one arm a little higher than the other (the close-up figure's
  // shoulders rise to meet it: gl/room-people.js girdle)
  setR(P, 'uarmL', m(-2, -10) * DEG, 0, m(0.07, 2.97)); setR(P, 'uarmR', m(-2, -13) * DEG, 0, m(-0.07, -3.05));
  setR(P, 'farmL', m(-12, -16) * DEG, 0, 0); setR(P, 'farmR', m(-10, -11) * DEG, 0, 0);
  setR(P, 'handL', m(-6, 12) * DEG, 0, 0); setR(P, 'handR', m(-6, 12) * DEG, 0, 0);
  P.root[1] += 0.014 * k;
  setR(P, 'spine', -5 * DEG * k, 0, 0);
  setR(P, 'chest', -5 * DEG * k, 0, 0);
  setR(P, 'head', -12 * DEG * k, 0, 0);
  return P;
}
// A yawn behind the hand: the head going back, the jaw dropping (ROOM_CLIPS' face).
const yawnK = (p) => smooth(0.14, 0.3, p) * (1 - smooth(0.46, 0.6, p));
function yawnPose(p) {
  const P = stance(p), k = held(p, 0.1, 0.56), y = yawnK(p);
  armTo(P, 'L', 'hangL'); armTo(P, 'R', 'hangR');
  zeroR(P, 'uarmR'); zeroR(P, 'farmR'); zeroR(P, 'handR');
  handToMouth(P, k);
  setR(P, 'chest', -3 * DEG * y, 0, 0);
  setR(P, 'neck', -5 * DEG * y, 0, 0);
  setR(P, 'head', -12 * DEG * y, 0, 0);
  return P;
}
// A long breath in and all of it out, the shoulders dropping.
// Asleep in a clone vat (gl/room-vat.js): weightless, so nothing hangs straight. The toes point, the knees are soft
// and not alike, the arms float a little off the body with the hands limp, the head is bowed and over to one side.
// Two slow breaths a cycle lift the chest and the arms with it, and once a cycle the right hand twitches.
function vatFloatPose(p) {
  const P = newPose(), b = Math.sin(2 * TAU * p), d = Math.sin(TAU * p), tw = bump(p, 0.63, 0.012);
  setR(P, 'pelvis', 3 * DEG, 2 * DEG * d, -1.5 * DEG);
  setR(P, 'thighL', (-9 - 2 * d) * DEG, -4 * DEG, 5 * DEG); setR(P, 'shinL', (16 + 3 * d) * DEG, 0, 0); setR(P, 'footL', 30 * DEG, 0, 3 * DEG);
  setR(P, 'thighR', (-3 + 1.5 * d) * DEG, 5 * DEG, -3 * DEG); setR(P, 'shinR', (9 - 2 * d) * DEG, 0, 0); setR(P, 'footR', 24 * DEG, 0, -4 * DEG);
  setR(P, 'spine', 5 * DEG, -2 * DEG, 1.5 * DEG);
  setR(P, 'chest', (4 - 2.5 * b) * DEG, 1.5 * DEG, -1 * DEG);
  arm(P, 'L', -8 - 3 * b, -6, 0.3 + 0.05 * b + 0.03 * d, -26 - 4 * b, -16, -6);
  arm(P, 'R', -4 - 2 * b, 8, -0.24 - 0.04 * b, -18 - 3 * b - 14 * tw, -12 - 20 * tw, 4);
  setR(P, 'neck', (16 + 1.5 * b) * DEG, -3 * DEG, 4 * DEG);
  setR(P, 'head', (13 + 1 * b) * DEG, -6 * DEG, 7 * DEG);
  return P;
}

function sighPose(p) {
  const P = stance(p), inn = smooth(0.12, 0.34, p) * (1 - smooth(0.38, 0.5, p)), out = smooth(0.38, 0.5, p) * (1 - smooth(0.62, 0.8, p));
  armTo(P, 'L', 'hangL'); armTo(P, 'R', 'hangR');
  setR(P, 'chest', (-5 * inn + 4 * out) * DEG, 0, 0);
  setR(P, 'head', (-6 * inn + 9 * out) * DEG, 0, 0);
  return P;
}

// ── Seated. The legs and hips are sitPose's, and the arms each one's. ──
// Nobody sits square: the room's seat (not the Coliseum crowd's, which is sitBody alone) has the left foot out
// in front and the right tucked back under the chair, the knees apart and not level, the hips turned a little
// and the shoulders off true, so a seated person looks settled rather than placed.
// ⚠ A SEATED THIGH IS AT GIMBAL LOCK. Local rotation is Rz·Rx·Ry, and a thigh raised to the seat is x ≈ -90, where
// z and y both turn it about its own length. Neither opens the knees: adding to them rolled the thigh, which swung
// the shins out with the knees still together and left the toes pointing in. seatLeg takes a leg as people
// describe it and works the Euler angles out from that.
// `flex` raises the thigh from hanging (90 is level), `spread` turns the knee out from straight ahead (negative
// across the other leg), `roll` turns the thigh about its own length (positive swings the foot in toward the other
// one), `knee` bends the shin from straight, `ankle` points the toes (positive down), `toe` turns the foot out. With
// the shin upright the foot follows the knee, so an open knee has its toes pointing out over it.
const _m3 = (A, Bm) => A.map((r) => [0, 1, 2].map((c) => r[0] * Bm[0][c] + r[1] * Bm[1][c] + r[2] * Bm[2][c]));
const _x3 = (a) => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]];
const _y3 = (a) => [[Math.cos(a), 0, Math.sin(a)], [0, 1, 0], [-Math.sin(a), 0, Math.cos(a)]];
function seatLeg(P, sd, { flex = 88, spread = 4, roll = 0, knee = 86, ankle = 0, toe = 6 } = {}) {
  const s = sd === 'L' ? 1 : -1, M = _m3(_y3(s * spread * DEG), _m3(_x3(-flex * DEG), _y3(s * roll * DEG)));
  const x = Math.asin(Math.max(-1, Math.min(1, M[2][1]))), y = Math.atan2(-M[2][0], M[2][2]), z = Math.atan2(-M[0][1], M[1][1]);
  for (const b of ['thigh', 'shin', 'foot']) zeroR(P, b + sd);
  setR(P, 'thigh' + sd, x, y, z); setR(P, 'shin' + sd, knee * DEG, 0, 0); setR(P, 'foot' + sd, ankle * DEG, s * toe * DEG, 0);
}
// The ways of sitting, as [left leg, right leg]. `rest` is everybody's: knees a hand apart, the left foot out in
// front and the right back under the seat, toes a little out. Each has a man's version in SEAT_WIDE.
const SEAT_LEGS = {
  // (the right foot's toes are on the floor: at ankle 8 it hung 2.4 cm over it, and the open set's 3 cm)
  rest: [{ flex: 84, spread: 5, knee: 66, ankle: -8, toe: 6 }, { flex: 90, spread: 3, knee: 100, ankle: 22, toe: 4 }],
  // his knees over his feet and his toes pointing straight out over them
  open: [{ flex: 86, spread: 17, knee: 74, ankle: -4, toe: 6 }, { flex: 90, spread: 15, knee: 94, ankle: 21, toe: 8 }],
  // slid forward, both legs out long and apart, toes out
  sprawl: [{ flex: 72, spread: 14, knee: 40, ankle: -14, toe: 10 }, { flex: 76, spread: 12, knee: 52, ankle: -8, toe: 12 }],
  // legs out in front, crossed at the ankle, left over right
  ankles: [{ flex: 78, spread: 2, roll: 18, knee: 46, ankle: -16, toe: 2 }, { flex: 80, spread: 2, roll: 10, knee: 50, ankle: -12, toe: 2 }],
  // out in front, the heels together and the toes apart
  anklesOpen: [{ flex: 78, spread: 8, knee: 46, ankle: -16, toe: 16 }, { flex: 80, spread: 8, knee: 50, ankle: -12, toe: 16 }],
  // the left leg crossed over the right knee, its foot hanging outside the right shin
  crossL: [{ flex: 106, spread: -18, roll: 20, knee: 82, ankle: -14, toe: 0 }, { flex: 86, spread: 6, knee: 82, ankle: 0, toe: 6 }],
  // a man's crossed leg: the left ankle up on the right knee
  fourL: [{ flex: 105, spread: 25, roll: 92, knee: 115, ankle: 8, toe: 0 }, { flex: 88, spread: 10, knee: 86, ankle: 0, toe: 10 }],
  // both feet drawn back under the seat, up on the toes, knees together
  tuck: [{ flex: 86, spread: 2, roll: 3, knee: 116, ankle: 26, toe: 2 }, { flex: 86, spread: 2, roll: 3, knee: 112, ankle: 24, toe: 2 }],
  tuckOpen: [{ flex: 86, spread: 12, knee: 110, ankle: 22, toe: 10 }, { flex: 86, spread: 12, knee: 106, ankle: 20, toe: 10 }],
};
// the right-over-left sets, mirrored
const mirrorLegs = ([l, r]) => [r, l];
SEAT_LEGS.crossR = mirrorLegs(SEAT_LEGS.crossL); SEAT_LEGS.fourR = mirrorLegs(SEAT_LEGS.fourL);
const SEAT_WIDE = { rest: 'open', ankles: 'anklesOpen', crossL: 'fourL', crossR: 'fourR', tuck: 'tuckOpen' };
function seatLegs(P, name) {
  const [l, r] = SEAT_LEGS[name] || SEAT_LEGS.rest;
  seatLeg(P, 'L', l); seatLeg(P, 'R', r);
  P.legs = name;
  return P;
}
// Each set's own angles, so a man's twin can swap the set and keep what the clip did to the shins and feet on top.
const LEG_BONES = ['thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
const LEG_R = {};
for (const n of Object.keys(SEAT_LEGS)) { const Q = seatLegs(newPose(), n); LEG_R[n] = LEG_BONES.map((b) => [0, 1, 2].map((k) => Q.r[B[b] * 3 + k])); }
const sitting = (lean = 4, legs = 'rest') => {
  const P = sitBody();
  zeroR(P, 'spine');
  seatLegs(P, legs);
  setR(P, 'pelvis', 0, 3 * DEG, -2 * DEG);
  setR(P, 'spine', lean * DEG, -3 * DEG, 2 * DEG);
  setR(P, 'chest', 0, -2 * DEG, -1.5 * DEG);
  return P;
};
// Hands on the lap, looking about the room.
function sitRestPose(p) {
  const P = sitting(-4), s = Math.sin(TAU * p);
  // the left hand in the lap, the right forearm along its thigh
  armTo(P, 'L', 'lapL'); armTo(P, 'R', 'lapR', 'leanR', 0.45);
  setR(P, 'chest', 1.5 * DEG * Math.cos(TAU * p * 2), 0, 0);
  setR(P, 'neck', 0, 6 * DEG * s, 0);
  setR(P, 'head', (5 + 2 * Math.sin(2 * TAU * p)) * DEG, 14 * DEG * s, 0);
  return P;
}
// Hands together, thumbs going, a heel tapping.
function sitClaspPose(p) {
  const P = sitting(-1), tap = Math.max(0, Math.sin(p * TAU * 9)), th = Math.sin(p * TAU * 13);
  armTo(P, 'L', 'claspL'); armTo(P, 'R', 'claspR');
  setR(P, 'handL', 2 * DEG * th, 0, 0); setR(P, 'handR', -2 * DEG * th, 0, 0);
  setR(P, 'footR', 7 * DEG * tap, 0, 0);
  setR(P, 'head', 4 * DEG, 10 * DEG * Math.sin(TAU * p), 0);
  return P;
}
// Forward, forearms on the thighs, head up.
function sitLeanPose(p) {
  const P = sitting(26);
  armTo(P, 'L', 'leanL'); armTo(P, 'R', 'leanR');
  setR(P, 'neck', -10 * DEG, 0, 0);
  setR(P, 'head', -8 * DEG, 12 * DEG * Math.sin(TAU * p), 0);
  return P;
}
// Back in the seat, looking at the ceiling.
function sitBackPose(p) {
  const P = sitting(-5), k = held(p, 0.15, 0.6);
  armTo(P, 'L', 'lapL'); armTo(P, 'R', 'lapR');
  setR(P, 'chest', -2 * DEG, 0, 0);
  setR(P, 'head', (4 - 16 * k) * DEG, 7 * DEG * Math.sin(TAU * p), 0);
  return P;
}
// Sprawled: slid down and well back, both legs out long, the right arm along the seat back and the left hand on
// the belly, the head tipped a little to one side and looking about.
function sitSprawlPose(p) {
  const P = sitting(-14, 'sprawl'), s = Math.sin(TAU * p);
  setR(P, 'chest', -5 * DEG, 4 * DEG * s, 0);
  arm(P, 'R', 88, 30, -1.15, -62, 4, 14); onBelly(P, 'L');
  setR(P, 'neck', 4 * DEG, 0, 0);
  setR(P, 'head', (3 + 2 * Math.sin(2 * TAU * p)) * DEG, 16 * DEG * s, 6 * DEG);
  return P;
}
// Slouched on a stool with his back to a bar: leant well back, the elbows hooked over the bar top behind,
// the forearms along it, loose in the shoulders, the head lolling a little and coming back.
function sitBarPose(p) {
  const P = sitting(-18), s = Math.sin(TAU * p);
  setR(P, 'chest', -8 * DEG, 5 * DEG * s, 0);
  arm(P, 'R', 88, 30, -1.15, -62, 4, 14); arm(P, 'L', 80, -36, 1.05, -70, 8, -10);
  setR(P, 'neck', 6 * DEG, 0, 0);
  setR(P, 'head', (4 + 3 * Math.sin(2 * TAU * p)) * DEG, 14 * DEG * s, 3 * DEG * s);
  return P;
}
// Three sheets to the wind on a barstool, side-on to the bar: leaning into it, the right elbow out on the bar top
// with the forearm along it and the hand hanging loose off the end, the left hand with a cigarette at the chest and
// up to the mouth now and then (smokePose's right hand, mirrored), the head lolling, and everything going round in a
// slow drunken circle that the chest and head each follow a beat late.
function sitBarSmokePose(p) {
  const P = sitting(3), s = Math.sin(TAU * p), c = Math.cos(TAU * p), s2 = Math.sin(TAU * p * 2 + 0.8);
  setR(P, 'spine', (2 + 2 * c) * DEG, 5 * DEG, (-8 + 3 * s) * DEG);
  setR(P, 'chest', (-2 + 2 * s2) * DEG, (7 + 2 * c) * DEG, (-4 + 2 * Math.sin(TAU * p - 0.6)) * DEG);
  arm(P, 'R', -14 + 3 * s, 28, -0.66 - 0.04 * c, -76 + 4 * s, 22, 10);
  const lift = smooth(0.30, 0.40, p) * (1 - smooth(0.52, 0.62, p)), mix = (a, b) => a + (b - a) * lift;
  for (const b of ['uarmL', 'farmL', 'handL']) zeroR(P, b);
  setR(P, 'uarmL', mix(-16.0, -44.0) * DEG, -mix(30.2, 58.0) * DEG, -mix(0.010, 0.46));
  setR(P, 'farmL', mix(-104.6, -118.0) * DEG, 0, 0);
  setR(P, 'handL', mix(-20, -27.4) * DEG, 0, -6 * DEG);
  setR(P, 'neck', 6 * DEG, 0, -4 * DEG * Math.sin(TAU * p - 1.1));
  setR(P, 'head', (7 + 4 * s2 - 8 * lift) * DEG, (-12 + 9 * Math.sin(TAU * p - 1.6)) * DEG, 7 * DEG * Math.sin(TAU * p - 1.3));
  return P;
}
// Arms folded.
function sitFoldPose(p) {
  const P = sitting(2), W = waitPose(p);
  for (const b of ['uarmR', 'farmR', 'handR', 'uarmL', 'farmL', 'handL']) { const i = B[b] * 3; P.r[i] = W.r[i]; P.r[i + 1] = W.r[i + 1]; P.r[i + 2] = W.r[i + 2]; }
  setR(P, 'head', 3 * DEG, 12 * DEG * Math.sin(TAU * p), 0);
  return P;
}
// One leg crossed over the other at the knee, the hands stacked on the top knee, sat back and looking about. A man's
// twin has the ankle up on the knee instead (SEAT_WIDE).
function sitCrossPose(p) {
  const P = sitting(-6, 'crossL'), s = Math.sin(TAU * p);
  setR(P, 'pelvis', 0, 4 * DEG, -3 * DEG);
  armTo(P, 'L', 'lapL', 'claspL', 0.6); armTo(P, 'R', 'lapR', 'claspR', 0.6);
  setR(P, 'uarmL', -6 * DEG, 0, 0); setR(P, 'uarmR', -10 * DEG, 0, 0);
  setR(P, 'footL', 6 * DEG * Math.max(0, Math.sin(TAU * p * 6)), 0, 0);
  setR(P, 'neck', 0, 5 * DEG * s, 0);
  setR(P, 'head', (3 + 2 * Math.sin(2 * TAU * p)) * DEG, 15 * DEG * s, 0);
  return P;
}
const sitCrossRPose = (p) => { const P = mirrored(sitCrossPose(p)); P.legs = 'crossR'; return P; };
// Legs out long, crossed at the ankle, sat well back with the hands folded on the belly.
function sitAnklesPose(p) {
  const P = sitting(-10, 'ankles'), s = Math.sin(TAU * p);
  onBelly(P, 'L'); onBelly(P, 'R');
  setR(P, 'chest', (-3 + 1.5 * Math.cos(TAU * p * 2)) * DEG, 0, 0);
  setR(P, 'head', (2 + 3 * held(p, 0.3, 0.55)) * DEG, 12 * DEG * s, 0);
  return P;
}
// Feet drawn back under the seat, leaning in with the forearms on the knees and the hands loose between them.
function sitTuckPose(p) {
  const P = sitting(20, 'tuck'), s = Math.sin(TAU * p);
  armTo(P, 'L', 'leanL'); armTo(P, 'R', 'leanR');
  setR(P, 'handL', 0, 0, 4 * DEG * s); setR(P, 'handR', 0, 0, -4 * DEG * s);
  setR(P, 'neck', -8 * DEG, 0, 0);
  setR(P, 'head', -6 * DEG, 14 * DEG * s, 0);
  return P;
}

// ── Seated side by side. Two people on one piece talk, laugh, show each other a phone, nudge each other: gl/room-people.js
// pairs them (pairPlan) and gives each its half on the same slot of the clock. Each clip is built with the other
// person on their left and mirrored for the right ('…L' and '…R'). Nothing reaches across to the other body: they
// turn, lean and look, which never puts a hand through somebody. ──
// turned toward the left by `k` of a conversational turn, from the hips up
function turnLeft(P, k) {
  setR(P, 'pelvis', 0, 6 * DEG * k, 0);
  setR(P, 'spine', 0, 10 * DEG * k, 2 * DEG * k);
  setR(P, 'chest', 0, 10 * DEG * k, 0);
  setR(P, 'neck', 0, 14 * DEG * k, 0);
  setR(P, 'head', 0, 18 * DEG * k, -3 * DEG * k);
}
// Talking: turned to them, the right hand making the point, the head going with it.
function sitChatPose(p) {
  const P = sitting(4), s = Math.sin(TAU * p * 3), beat = Math.max(0, Math.sin(TAU * p * 5)), on = held(p, 0.08, 0.86);
  turnLeft(P, 1);
  armTo(P, 'L', 'lapL');
  armTo(P, 'R', 'lapR', 'leanR', 0.3);
  setR(P, 'uarmR', -26 * DEG * on, 20 * DEG * on, -0.15 * on);
  setR(P, 'farmR', (-30 - 12 * beat) * DEG * on, 0, 0);
  setR(P, 'handR', -10 * DEG * on, 0, 14 * DEG * s * on);
  setR(P, 'head', (2 - 4 * beat * on) * DEG, 4 * DEG * s, 0);
  return P;
}
// Listening: turned to them, hands together, a nod now and then.
function sitListenPose(p) {
  const P = sitting(6), nod = bump(p, 0.3, 0.03) + bump(p, 0.62, 0.03) + 0.6 * bump(p, 0.82, 0.025);
  turnLeft(P, 0.85);
  armTo(P, 'L', 'claspL'); armTo(P, 'R', 'claspR');
  setR(P, 'neck', 6 * DEG * nod, 0, 0);
  setR(P, 'head', (4 + 10 * nod) * DEG, 0, 0);
  return P;
}
// Both laughing: turned in, rocking back on the laugh, a hand to the chest.
function sitLaughPairPose(p) {
  const P = sitting(2), laugh = held(p, 0.15, 0.6), shake = Math.sin(TAU * p * 14) * laugh;
  turnLeft(P, 0.7 - 0.3 * laugh);
  setR(P, 'spine', (-6 * laugh + 2 * shake) * DEG, 0, 0);
  setR(P, 'chest', (-4 * laugh + 1.5 * shake) * DEG, 0, 0);
  armTo(P, 'L', 'lapL'); armTo(P, 'R', 'lapR', 'collarR', 0.7 * laugh);
  setR(P, 'head', (-10 * laugh + 2 * shake) * DEG, 0, 0);
  return P;
}
const LAUGH_FACE = (p) => { const l = held(p, 0.15, 0.6); return { open: 0.3 * l, round: 0.1 }; };
// Showing them something on the phone: it held out low toward them, glancing from it to their face.
function sitShowPhonePose(p) {
  const P = takeArms(sitting(10), phonePose(p)), look = held(p, 0.45, 0.7);
  turnLeft(P, 0.6);
  setR(P, 'uarmR', -8 * DEG, 16 * DEG, -0.1); setR(P, 'uarmL', -6 * DEG, 12 * DEG, -0.08);
  setR(P, 'head', -14 * DEG * look, 10 * DEG * look, 0);
  return P;
}
// Leaning over to look at it: turned and bent toward them, eyes down on their hands.
function sitLookPhonePose(p) {
  const P = sitting(16), k = held(p, 0.05, 0.9);
  turnLeft(P, 1);
  setR(P, 'spine', 0, 0, 7 * DEG * k);
  armTo(P, 'L', 'lapL'); armTo(P, 'R', 'leanR');
  setR(P, 'neck', 8 * DEG * k, 0, 0);
  setR(P, 'head', 16 * DEG * k, 6 * DEG * k, 0);
  return P;
}
// A nudge: leaning in and bumping them with the shoulder, then back, grinning.
function sitNudgePose(p) {
  const P = sitting(4), bumpK = bump(p, 0.32, 0.05), back = held(p, 0.4, 0.8);
  turnLeft(P, 0.5);
  setR(P, 'spine', 0, 0, 12 * DEG * bumpK);
  setR(P, 'chest', 0, 0, 5 * DEG * bumpK);
  armTo(P, 'L', 'lapL'); armTo(P, 'R', 'lapR');
  setR(P, 'head', (-4 * back) * DEG, 8 * DEG * back, -6 * DEG * bumpK);
  return P;
}
// Nudged: knocked a little away on the bump and turning back to them with a look.
function sitNudgedPose(p) {
  const P = sitting(4), hit = bump(p, 0.34, 0.05), look = held(p, 0.4, 0.85);
  turnLeft(P, 0.3 + 0.6 * look);
  setR(P, 'spine', 0, 0, -9 * DEG * hit);
  setR(P, 'chest', 0, 0, -4 * DEG * hit);
  armTo(P, 'L', 'claspL'); armTo(P, 'R', 'claspR');
  setR(P, 'head', -3 * DEG * look, 0, 5 * DEG * hit);
  return P;
}
// the same clip for the other one on their right
// The body and head are mirrored; the arms are left as they were, so what's in the right hand stays in the right
// hand (gl/figure-reach.js holds it there) and is held out to whoever's on that side the same. The legs go back to
// the set as it is: mirrored, they'd not match the angles a man's twin swaps from.
const ARM_BONES = ['uarmR', 'farmR', 'handR', 'uarmL', 'farmL', 'handL'];
const toRight = (fn) => (p) => { const Q = fn(p); return seatLegs(takeArms(mirrored(Q), Q, ARM_BONES), Q.legs || 'rest'); };
// ── At home on a sofa or an armchair. What's in the hand is gl/figure-reach.js CLIP_HANDS's, drawn by gl/room-held.js. ──
// A mug of something hot in both hands on the lap, blown on and sipped twice a cycle.
function sitMugPose(p) {
  const P = sitting(-4, 'ankles'), lift = held(p, 0.18, 0.36) + held(p, 0.62, 0.78);
  armTo(P, 'L', 'lapL', 'claspL', 0.7);
  restToMouth(P, 'claspR', 'claspR', 0, lift);
  setR(P, 'head', (-6 * lift + 3) * DEG, 10 * DEG * Math.sin(TAU * p) * (1 - lift), 0);
  return P;
}
// A can on the knee, sat back, a swig now and then, the head going back for it.
function sitCanPose(p) {
  const P = sitting(-8), lift = held(p, 0.3, 0.46);
  armTo(P, 'L', 'lapL');
  restToMouth(P, 'lapR', 'leanR', 0.5, lift);
  setR(P, 'handR', -18 * DEG * lift, 0, 0);
  setR(P, 'head', (-12 * lift + 3) * DEG, 12 * DEG * Math.sin(TAU * p) * (1 - lift), 0);
  return P;
}
// A paperback open in the left hand, the legs crossed, a page turned with the right once a cycle.
function sitBookPose(p) {
  const P = sitting(6, 'crossL'), turn = bump(p, 0.62, 0.04);
  armTo(P, 'L', 'lapL', 'leanL', 0.4);
  setR(P, 'uarmL', -24 * DEG, 0, 0); setR(P, 'farmL', -24 * DEG, 0, 0);
  armTo(P, 'R', 'lapR', 'claspR', 0.4 + 0.6 * turn);
  setR(P, 'uarmR', -18 * DEG * turn, 0, 0);
  setR(P, 'neck', 8 * DEG, 0, 0); setR(P, 'head', (16 + 2 * Math.sin(TAU * p * 3)) * DEG, -6 * DEG, 0);
  return P;
}
// Flicking through the channels: the remote pointed at the set, a press every couple of seconds, sat well back.
function sitRemotePose(p) {
  const P = sitting(-10, 'sprawl'), press = Math.max(0, Math.sin(TAU * p * 4)) ** 6, up = held(p, 0.1, 0.85);
  armTo(P, 'L', 'lapL');
  armTo(P, 'R', 'lapR', 'leanR', 0.6);
  setR(P, 'uarmR', -30 * DEG * up, 8 * DEG * up, 0); setR(P, 'farmR', 30 * DEG * up, 0, 0);
  setR(P, 'handR', (-12 * up - 6 * press) * DEG, 0, 0);
  setR(P, 'head', -2 * DEG, 0, 0);
  return P;
}
// Playing a game: the pad in both hands, leaning in at the screen, thumbs going, a jolt when something happens.
// `mood` is +1 for a win, -1 for a loss, 0 for playing on.
const gamePose = (mood = 0, turn = 0) => (p) => {
  const P = sitting(mood < 0 ? -12 : 18, mood ? 'rest' : 'tuck'), th = Math.sin(TAU * p * 11), jolt = bump(p, 0.45, 0.03), end = held(p, 0.55, 0.86);
  if (turn) turnLeft(P, turn * end);
  armTo(P, 'L', 'leanL', 'claspL', 0.7); armTo(P, 'R', 'leanR', 'claspR', 0.7);
  setR(P, 'uarmL', -14 * DEG, 0, 0); setR(P, 'uarmR', -14 * DEG, 0, 0);
  setR(P, 'handL', 3 * DEG * th, 0, 0); setR(P, 'handR', -3 * DEG * th, 0, 0);
  setR(P, 'spine', -4 * DEG * jolt, 0, 0);
  if (mood > 0) { setR(P, 'uarmL', -70 * DEG * end, 0, 0.3 * end); setR(P, 'uarmR', -70 * DEG * end, 0, -0.3 * end); setR(P, 'head', -12 * DEG * end, 0, 0); }
  if (mood < 0) { setR(P, 'spine', -6 * DEG * end, 0, 0); setR(P, 'head', (-14 * end) * DEG, 0, 0); setR(P, 'neck', -6 * DEG * end, 0, 0); }
  setR(P, 'neck', -6 * DEG * (1 - end), 0, 0);
  return P;
};
// Lying back with the book held up over the face.
function lieBookPose(p) {
  const P = lieBackPose(p), turn = bump(p, 0.6, 0.04);
  setR(P, 'uarmL', 0, 0, 0); arm(P, 'L', -70, -10, 0.1, -70, -10);
  arm(P, 'R', -40 - 20 * turn, 20, -0.1, -80, -10);
  setR(P, 'head', 12 * DEG, 0, 0);
  return P;
}
// Side by side: a can raised to theirs, a clink, and a swig.
function sitCheersPose(p) {
  const P = sitting(4), up = held(p, 0.12, 0.42), clink = bump(p, 0.32, 0.025), drink = held(p, 0.55, 0.78);
  turnLeft(P, 0.8 * (1 - drink));
  armTo(P, 'L', 'lapL');
  restToMouth(P, 'lapR', 'leanR', 0.5, drink);
  setR(P, 'uarmR', (-48 * up) * DEG, 26 * DEG * up, -0.25 * up); setR(P, 'farmR', (30 * up + 6 * clink) * DEG, 0, 0);
  setR(P, 'head', (-10 * drink) * DEG, 0, 0);
  return P;
}
// Handing the remote over: held out to them, and let go of. The other takes it with the same move, so it reads as
// passed either way.
function sitPassRemotePose(p) {
  const P = sitting(8), out = held(p, 0.15, 0.55);
  turnLeft(P, 0.9);
  armTo(P, 'L', 'lapL');
  armTo(P, 'R', 'lapR', 'leanR', 0.4);
  setR(P, 'uarmR', -40 * DEG * out, 40 * DEG * out, -0.2 * out); setR(P, 'farmR', 40 * DEG * out, 0, 0);
  return P;
}
// What two seated people do together, as [one, the other, how often]; pairPlan swaps who's who each time.
// `home` ones only on a sofa or an armchair, where there's a set to watch and a game to play (pairsOf).
export const ACTOR_PAIR_ACTS = [['sitChat', 'sitListen', 4], ['sitLaughPair', 'sitLaughPair', 1.5], ['sitShowPhone', 'sitLookPhone', 1.5], ['sitNudge', 'sitNudged', 0.8],
  ['sitCheers', 'sitCheers', 1, 'home'], ['sitGamePair', 'sitGamePair', 1.5, 'home'], ['sitGameWin', 'sitGameLose', 1, 'home'], ['sitPassRemote', 'sitPassRemote', 0.6, 'home']];
// The same for two people stood facing each other (gl/room-people.js pairsOf). Their looks go to opposite hands, which is
// the same way for the two of them; `see` is how much of it they spend looking at each other.
export const ACTOR_STAND_ACTS = [{ a: 'talk', b: 'listen', w: 4, see: 0.8 }, { a: 'talk', b: 'idleArms', w: 1.2, see: 0.8 }, { a: 'talk', b: 'wait', w: 1, see: 0.7 },
  { a: 'mo.laugh.R3', b: 'mo.laugh.L2', w: 1.1, see: 0.6 }, { a: 'mo.look.R2', b: 'mo.look.L2', w: 0.6, see: 0 }];
// One pose's arms, neck and head on another's body: a standing clip's hands on a seated or lying body.
const UPPER_BONES = ['uarmR', 'farmR', 'handR', 'uarmL', 'farmL', 'handL', 'neck', 'head'];
function takeArms(P, Q, bones = UPPER_BONES) {
  for (const b of bones) { const i = B[b] * 3; P.r[i] = Q.r[i]; P.r[i + 1] = Q.r[i + 1]; P.r[i + 2] = Q.r[i + 2]; }
  return P;
}
// An arm set straight from its angles, as ARM_AT holds them: [flexion deg, twist deg, abduction rad, elbow deg, wrist deg].
function arm(P, side, f, tw, ab, el, wr = -8, wz = 0) {
  zeroR(P, 'uarm' + side); zeroR(P, 'farm' + side); zeroR(P, 'hand' + side);
  setR(P, 'uarm' + side, f * DEG, tw * DEG, ab); setR(P, 'farm' + side, el * DEG, 0, 0); setR(P, 'hand' + side, wr * DEG, 0, wz * DEG);
}
// The right hand from where it rests to the mouth: `k` of the way from between two of ARM_AT's places (`kb` between
// them) to handToMouth's end. (handToMouth sets the whole arm, and setR adds: laid over an arm already resting on the
// knee, the two elbows summed to 200 degrees and the mug was held by a forearm folded back through its own arm.)
function restToMouth(P, a, b, kb, k) {
  const m = ARM_AT.mouthR, v = ARM_AT[a].map((x, i) => { const r = x + (ARM_AT[b][i] - x) * kb; return r + (m[i] - r) * k; });
  arm(P, 'R', v[0], v[1], v[2], v[3], v[4], v[5]);
}
// The hands loosely on the belly, as listenPose holds them at the belt.
function onBelly(P, side) { if (side === 'R') arm(P, 'R', -10.4, 59.7, -0.171, -68.5, -10); else arm(P, 'L', -15.2, -64.4, 0.168, -63.3, -10); }

// ── Seated, doing something. ──
function sitPhonePose(p) { return takeArms(sitting(8), phonePose(p)); }
// A tablet or a paper low on the lap, the head down to it, and a page turned once a cycle.
function sitReadPose(p) {
  const P = takeArms(sitting(10), phonePose(p)), turn = bump(p, 0.55, 0.04);
  setR(P, 'farmR', 14 * DEG, 0, 0); setR(P, 'farmL', 14 * DEG, 0, 0);
  setR(P, 'uarmR', 0, -22 * DEG * turn, -0.12 * turn);
  setR(P, 'head', 8 * DEG, 0, 0);
  return P;
}
// A drink in the right hand, on the thigh between two sips.
function sitDrinkPose(p) {
  const P = sitting(4), lift = smooth(0.14, 0.24, p) * (1 - smooth(0.34, 0.44, p)) + smooth(0.64, 0.74, p) * (1 - smooth(0.84, 0.94, p));
  armTo(P, 'L', 'lapL');
  handToMouth(P, lift);
  setR(P, 'handR', -16 * DEG * lift, 0, 6 * DEG);
  setR(P, 'head', (-10 * lift + 4) * DEG, 8 * DEG * Math.sin(TAU * p) * (1 - lift), 0);
  return P;
}
// At a wheel: sat up, both hands forward on the rim, the head steady, the wheel worked a little.
function sitDrivePose(p) {
  const P = sitting(6), s = Math.sin(TAU * p);
  arm(P, 'R', -62 + 4 * s, 18, -0.12, -38 - 4 * s, -10);
  arm(P, 'L', -62 - 4 * s, -18, 0.12, -38 + 4 * s, -10);
  setR(P, 'head', 2 * DEG, 5 * DEG * Math.sin(TAU * p * 2), 0);
  return P;
}
// At the wheel with the right hand on it and the left up, waving: the hitcher's wave, mirrored.
function sitDriveWavePose(p) {
  const P = sitDrivePose(0), w = Math.sin(2 * TAU * p);
  zeroR(P, 'uarmL'); zeroR(P, 'farmL'); zeroR(P, 'handL');
  setR(P, 'uarmL', -0.30, 0, 2.25);
  setR(P, 'farmL', 0, 0, 0.85 - 0.40 * w);
  setR(P, 'handL', 0, 0, -0.15 * w);
  setR(P, 'head', -2 * DEG, 0, 8 * DEG);
  return P;
}
function sitSmokePose(p) {
  const P = sitting(2), lift = smooth(0.10, 0.24, p) * (1 - smooth(0.40, 0.54, p)), out = bump(p, 0.62, 0.06);
  armTo(P, 'L', 'lapL');
  handToMouth(P, lift);
  setR(P, 'head', (2 - 3 * lift - 9 * out) * DEG, 8 * DEG * Math.sin(TAU * p + 1.4) * (1 - lift), 0);
  return P;
}
// ── At a table with a habit (client/shared/table-stash.js, gl/room-stash.js draws the kit). Each starts from a
// chair pulled up to a top about 0.3 m over the seat, the forearms out over it and the head down to the work.
// `ra` and `la` nudge each arm off the rest: [flexion deg, twist deg, elbow deg].
function atTable(lean = 14, ra = [0, 0, 0], la = [0, 0, 0]) {
  const P = sitting(lean);
  arm(P, 'R', -50 + ra[0], 22 + ra[1], -0.1, -62 + ra[2], -8, -4);
  arm(P, 'L', -48 + la[0], -24 + la[1], 0.1, -60 + la[2], -8, 4);
  return P;
}
// Cutting lines with a card: the right hand chopping quick and small, the left steadying the mirror, head down.
function sitCutPose(p) {
  const ch = Math.sin(14 * TAU * p), sw = Math.sin(2 * TAU * p);
  const P = atTable(18, [3 * ch, 6 * sw, 4 * ch], [0, 0, 0]);
  setR(P, 'handR', (-14 + 10 * ch) * DEG, 0, -4 * DEG);
  setR(P, 'neck', 16 * DEG, 0, 0);
  setR(P, 'head', (22 + 2 * bump(p, 0.5, 0.05)) * DEG, -6 * DEG, 0);
  return P;
}
// A line off the table: down to it with the note in the right hand and the left holding the other nostril,
// one long pull along it, then up hard, the head back, eyes shut, and a pinch and a sniff.
function sitLinePose(p) {
  const down = smooth(0.06, 0.22, p) * (1 - smooth(0.46, 0.56, p)), pull = smooth(0.24, 0.44, p) * (1 - smooth(0.46, 0.5, p));
  const back = smooth(0.48, 0.56, p) * (1 - smooth(0.78, 0.95, p)), pinch = smooth(0.56, 0.64, p) * (1 - smooth(0.8, 0.92, p));
  const P = atTable(14 + 28 * down - 10 * back, [-18 * down + 10 * pull, 0, -30 * down], [0, 0, 0]);
  setR(P, 'handR', (-20 - 10 * down) * DEG, 0, 6 * DEG * pull);
  // the left hand up to the face while they're down; after, to the nose
  const k = Math.max(down, pinch);
  setR(P, 'uarmL', (-38 - 40 * k) * DEG, (-26 - 40 * k) * DEG, 0.1 - 0.5 * k);
  setR(P, 'farmL', (-60 - 24 * k) * DEG, 0, 0);
  setR(P, 'chest', (10 * down - 6 * back) * DEG, 0, 0);
  setR(P, 'neck', (22 * down - 14 * back) * DEG, 0, 0);
  setR(P, 'head', (26 * down - 22 * back) * DEG, 4 * DEG * back * Math.sin(6 * TAU * p), 4 * DEG * back);
  return P;
}
// Sorting pills on the table with one finger, the other hand flat, slow, head down.
function sitSortPose(p) {
  const s = Math.sin(3 * TAU * p);
  const P = atTable(16, [4 * s, 8 * Math.cos(3 * TAU * p), 6 * s], [0, 0, 0]);
  setR(P, 'neck', 12 * DEG, 0, 0);
  setR(P, 'head', 18 * DEG, -4 * DEG * s, 0);
  return P;
}
// One off the dish: a reach to the table, the hand to the mouth, the head back to get it down, then the
// glass to the mouth and a swallow.
function sitPillPose(p) {
  const reach = smooth(0.04, 0.16, p) * (1 - smooth(0.2, 0.3, p));
  const pill = smooth(0.24, 0.34, p) * (1 - smooth(0.42, 0.5, p)), tip = smooth(0.34, 0.42, p) * (1 - smooth(0.5, 0.6, p));
  const glass = smooth(0.58, 0.68, p) * (1 - smooth(0.82, 0.92, p)), gulp = smooth(0.66, 0.72, p) * (1 - smooth(0.8, 0.86, p));
  const P = sitting(6 + 10 * reach);
  armTo(P, 'L', 'lapL', 'leanL', 0.4);
  // (from the lap to the dish and from there to the mouth in one move: it jumped between the two in a frame)
  { const m = ARM_AT.mouthR, d = [-56, 24, -0.1, -74, -8, 0], up = Math.max(pill, glass), v = ARM_AT.lapR.map((x, i) => { const r = mixN(x, d[i], reach); return mixN(r, m[i], up); }); arm(P, 'R', v[0], v[1], v[2], v[3], v[4], v[5]); }
  setR(P, 'neck', (-8 * tip - 8 * gulp + 8 * reach) * DEG, 0, 0);
  setR(P, 'head', (-18 * tip - 16 * gulp + 14 * reach + 3) * DEG, 0, 0);
  return P;
}
// Packing a pipe: both hands close together over the table, the right thumb working at the bowl.
function sitPackPose(p) {
  const w = Math.sin(8 * TAU * p);
  const P = atTable(16, [-6, -10, -10 + 4 * w], [-6, 12, -12]);
  setR(P, 'handR', (-20 + 8 * w) * DEG, 0, 0);
  setR(P, 'neck', 14 * DEG, 0, 0);
  setR(P, 'head', 20 * DEG, 0, 0);
  return P;
}
// The pipe: right hand to the mouth with it, the left cupping a lighter under the bowl, a long pull with the
// chest filling, held, and the head going back to let it out.
function sitPipePose(p) {
  const lift = smooth(0.06, 0.18, p) * (1 - smooth(0.6, 0.72, p)), pull = smooth(0.2, 0.5, p) * (1 - smooth(0.55, 0.62, p));
  const out = smooth(0.62, 0.7, p) * (1 - smooth(0.84, 0.98, p));
  const P = sitting(4);
  handToMouth(P, lift);
  armTo(P, 'L', 'lapL', 'cupL', lift * (1 - smooth(0.5, 0.58, p)));
  setR(P, 'chest', (-5 * pull - 3 * out) * DEG, 0, 0);
  setR(P, 'neck', (6 * lift - 10 * out) * DEG, 0, 0);
  setR(P, 'head', (8 * lift - 22 * out) * DEG, 0, 0);
  return P;
}
// Cooking it up: the spoon in the left hand a little off the table, the lighter in the right under it, still.
function sitCookPose(p) {
  const f = Math.sin(23 * TAU * p) * 0.6;
  const P = atTable(16, [-4, -14, -14 + f], [-10, 10, -16]);
  setR(P, 'handL', -4 * DEG, 0, 0);
  setR(P, 'neck', 14 * DEG, 0, 0);
  setR(P, 'head', 22 * DEG, 4 * DEG, 0);
  return P;
}
// Shaking a can before the rag: the right fist going up and down by the chest.
function sitShakePose(p) {
  const s = Math.sin(10 * TAU * p);
  const P = sitting(6);
  armTo(P, 'L', 'lapL');
  arm(P, 'R', -30 + 8 * s, 30, -0.1, -96 + 10 * s, -10);
  setR(P, 'head', 6 * DEG, 8 * DEG, 0);
  return P;
}
// Pouring: the right hand out over the table, the wrist turning the bottle over the glass, and back.
function sitPourPose(p) {
  const tip = smooth(0.2, 0.36, p) * (1 - smooth(0.6, 0.76, p));
  const P = atTable(12, [-6, 0, -10], [0, 0, 0]);
  setR(P, 'handR', -10 * DEG, 0, -50 * DEG * tip);
  setR(P, 'neck', 10 * DEG, 0, 0);
  setR(P, 'head', 16 * DEG, 0, 0);
  return P;
}
// Asleep in the chair: the head dropping forward, and once a cycle it jerks up and goes down again.
function sitDozePose(p) {
  const P = sitting(10), jerk = smooth(0.7, 0.73, p) * (1 - smooth(0.76, 0.9, p)), b = Math.sin(2 * TAU * p);
  armTo(P, 'L', 'lapL'); armTo(P, 'R', 'lapR');
  setR(P, 'chest', 3 * DEG + 1.5 * DEG * b, 0, 0);
  setR(P, 'neck', (24 - 22 * jerk) * DEG, 0, 4 * DEG);
  setR(P, 'head', (20 - 18 * jerk) * DEG, 6 * DEG * jerk, 5 * DEG * (1 - jerk));
  return P;
}
// Out cold in the chair: slid down and over to one side, the arms hanging and the head on the shoulder.
function sitSlumpPose(p) {
  const P = sitting(-14), b = Math.sin(2 * TAU * p);
  setR(P, 'spine', 0, 0, 6 * DEG); setR(P, 'chest', 2 * DEG * b, 0, 8 * DEG);
  arm(P, 'L', -14, 0, 0.18, -18, -10); arm(P, 'R', -6, 0, -0.1, -10, -10);
  setR(P, 'neck', 14 * DEG, 0, 14 * DEG); setR(P, 'head', 16 * DEG, -10 * DEG, 14 * DEG);
  return P;
}

// ── Lying down. Each is posed upright, as if stood against the bed, and laid on its back by gl/room-people.js
// placeOf, the front to the ceiling; the ones on their side roll over in the pose (onSide). A pillow lifts the
// head, and the feet fall a little apart and point. ──
function lying(p, breaths = 2) {
  const P = newPose(), b = Math.sin(breaths * TAU * p);
  for (const s of ['L', 'R']) {
    setR(P, 'thigh' + s, -4 * DEG, 0, (s === 'L' ? 3 : -3) * DEG);
    setR(P, 'shin' + s, 6 * DEG, 0, 0);
    setR(P, 'foot' + s, 24 * DEG, 0, 0);
  }
  arm(P, 'L', -2, 0, 0.12, -10, -6); arm(P, 'R', -2, 0, -0.12, -10, -6);
  setR(P, 'chest', -2 * DEG * b, 0, 0);
  setR(P, 'head', 14 * DEG, 0, 0);
  return P;
}
// Rolled onto the side, the left side up: a quarter turn of the whole body about its length, and the middle a
// little higher off the bed. In the pose, not in the placing, so turning over blends like any other move.
// The top leg comes down onto the bottom one, knee on knee and ankle on ankle: `drop` degrees in at the hip and
// `turn` degrees of twist to bring the foot back up (more bent knees need more of both; measured, each pose's
// own). The bottom leg loses lying's splay, so it lies along the bed.
function onSide(P, drop = 18, turn = 18) {
  setR(P, 'pelvis', 0, -Math.PI / 2, 0); P.root[2] += 0.06;
  setR(P, 'thighL', 0, -turn * DEG, -drop * DEG); setR(P, 'thighR', 0, 0, 3 * DEG);
  return P;
}
// Awake on the back, hands on the belly, a knee coming up now and then, looking about.
function lieBackPose(p) {
  const P = lying(p), k = held(p, 0.2, 0.6), look = Math.sin(TAU * p);
  onBelly(P, 'L'); onBelly(P, 'R');
  setR(P, 'thighL', -38 * DEG * k, 0, 0); setR(P, 'shinL', 72 * DEG * k, 0, 0);
  setR(P, 'neck', 0, 10 * DEG * look, 0); setR(P, 'head', 0, 16 * DEG * look, 0);
  return P;
}
// An arm over the eyes.
function lieArmPose(p) {
  const P = lying(p);
  onBelly(P, 'L');
  arm(P, 'R', -112, 68.8, 0.56, -118.8, -20);
  setR(P, 'thighR', -30 * DEG, 0, 0); setR(P, 'shinR', 58 * DEG, 0, 0);
  return P;
}
// A phone held up over the face, a thumb going.
function liePhonePose(p) {
  const P = lying(p), th = Math.sin(TAU * p * 9);
  arm(P, 'R', -74, 24, -0.04, -64, -12 + 4 * th, 8); arm(P, 'L', -72, -22, 0.04, -62, -12, -8);
  setR(P, 'head', -6 * DEG, 0, 0);
  return P;
}
// On a press bench, pressing (plugins/weightbench `lift`): four reps a cycle, each lowered slow to the chest with the
// elbows flared, a breath at the bottom and driven back up to lockout, the last one a grind. The feet are planted off the
// pad's end, knees bent over them; the head flat, the eyes on the bar. gl/room-held.js draws the bar between the palms.
function liePressPose(p) {
  const P = lying(p, 4), reps = 4, q = (p * reps) % 1, last = p * reps >= reps - 1;
  // 0 at lockout, 1 with the bar on the chest: down over 45% of the rep, a beat there, up over 30% (slower on the last)
  const up = last ? 0.45 : 0.3, e = q < 0.45 ? smooth(0, 0.45, q) : q < 0.55 ? 1 : 1 - smooth(0.55, 0.55 + up, q);
  const lerp = (a, b) => a + (b - a) * e;
  arm(P, 'L', lerp(-88, -22), lerp(4, 0), lerp(0.28, 1.15), lerp(-6, -100), -4);
  arm(P, 'R', lerp(-88, -22), lerp(-4, 0), lerp(-0.28, -1.15), lerp(-6, -100), -4);
  for (const s of ['L', 'R']) { setR(P, 'thigh' + s, -14 * DEG, 0, (s === 'L' ? 14 : -14) * DEG); setR(P, 'shin' + s, 88 * DEG, 0, 0); setR(P, 'foot' + s, -6 * DEG, 0, 0); }
  // the chest lifts into the drive, the head stays down
  setR(P, 'chest', -5 * DEG * (1 - e), 0, 0); setR(P, 'head', 4 * DEG, 0, 0);
  return P;
}
// On the side, awake: the knees drawn up a little, the lower arm under the head and the other on the bed.
function lieSidePose(p) {
  const P = lying(p);
  for (const [s, f, k] of [['L', -34, 44], ['R', -42, 58]]) { setR(P, 'thigh' + s, f * DEG, 0, 0); setR(P, 'shin' + s, k * DEG, 0, 0); }
  setR(P, 'spine', 8 * DEG, 0, 0);
  arm(P, 'R', -98, 40, 0.05, -122, -10); arm(P, 'L', -36, -20, -0.12, -42, -6);
  setR(P, 'head', -8 * DEG, 10 * DEG * Math.sin(TAU * p), 0);
  return onSide(P);
}
// Asleep on the side, curled, both hands up by the face. Slower breaths.
function sleepSidePose(p) {
  const P = lying(p, 2);
  for (const [s, f, k] of [['L', -60, 88], ['R', -70, 98]]) { setR(P, 'thigh' + s, f * DEG, 0, 0); setR(P, 'shin' + s, k * DEG, 0, 0); }
  setR(P, 'spine', 16 * DEG, 0, 0); setR(P, 'chest', 6 * DEG, 0, 0);
  arm(P, 'R', -84, 40, 0.02, -126, -16); arm(P, 'L', -70, -40, -0.06, -118, -12);
  setR(P, 'head', 2 * DEG, 0, 0);
  return onSide(P, 27, 18);
}
// Asleep on the back, the head turned on the pillow and the mouth open.
function sleepBackPose(p) {
  const P = lying(p, 2);
  onBelly(P, 'R');
  setR(P, 'thighL', -10 * DEG, 0, 8 * DEG); setR(P, 'shinL', 20 * DEG, 0, 0);
  setR(P, 'neck', 0, 12 * DEG, 0); setR(P, 'head', 0, 20 * DEG, 6 * DEG);
  return P;
}
// Passed out where they fell: an arm flung out, a knee fallen sideways, the head rolled over.
function sprawlPose(p) {
  const P = lying(p, 2);
  arm(P, 'R', -10, 0, -1.35, -24, 4); onBelly(P, 'L');
  setR(P, 'thighL', -36 * DEG, 0, 24 * DEG); setR(P, 'shinL', 68 * DEG, 0, 0);
  setR(P, 'neck', 0, 18 * DEG, 0); setR(P, 'head', -6 * DEG, 26 * DEG, 12 * DEG);
  return P;
}

// AWAY (plugins/trip): the body somebody on a dissociative leaves behind, eyes half open and nobody behind them.
// On the floor, over on the side they went down on: knees part bent and not quite together, the under arm out along the
// floor, the top hand open in front of the hips, the cheek down. Slack, never curled up as a sleeper is.
function goneSidePose(p) {
  const P = lying(p, 2);
  for (const [s, f, k] of [['L', -46, 70], ['R', -24, 38]]) { setR(P, 'thigh' + s, f * DEG, 0, 0); setR(P, 'shin' + s, k * DEG, 0, 0); }
  setR(P, 'spine', 10 * DEG, 0, 0); setR(P, 'chest', 4 * DEG, 0, 0);
  arm(P, 'R', -118, 30, 0.02, -34, 2); arm(P, 'L', -34, -26, -0.05, -48, 4);
  setR(P, 'neck', 4 * DEG, 0, -5 * DEG); setR(P, 'head', -2 * DEG, 5 * DEG, -7 * DEG);
  return onSide(P, 24, 16);
}
// On a bed or a sofa, as they were lying: flat, the hands open beside them, the face to the ceiling.
function goneBackPose(p) {
  const P = lying(p, 2);
  arm(P, 'L', -4, 30, 0.34, -16, 6); arm(P, 'R', -2, -34, -0.42, -12, 6);
  setR(P, 'thighL', -8 * DEG, 0, 7 * DEG); setR(P, 'shinL', 14 * DEG, 0, 0);
  setR(P, 'neck', 0, -6 * DEG, 0); setR(P, 'head', -4 * DEG, -12 * DEG, -5 * DEG);
  return P;
}
// In a chair: the head gone down and a little over, the back let go, the hands open on the thighs.
function sitGonePose(p) {
  const P = sitting(6), b = Math.sin(2 * TAU * p);
  armTo(P, 'L', 'lapL'); armTo(P, 'R', 'lapR');
  setR(P, 'spine', 7 * DEG, 0, 3 * DEG); setR(P, 'chest', 8 * DEG + 1.4 * DEG * b, 0, 3 * DEG);
  setR(P, 'neck', 25 * DEG, 0, 5 * DEG); setR(P, 'head', 22 * DEG, -5 * DEG, 8 * DEG);
  return P;
}

// A lying pose with the quarter turn that lays it down in it, for a body on the floor with no bed's frame to put it there.
// Its clip's face says `laid`, and gl/room-people.js rests the lowest of the skin on the floor instead of the soles.
const laidDown = (fn) => (p) => { const P = fn(p); setR(P, 'pelvis', -Math.PI / 2, 0, 0); return P; };

// Sunbathing on a towel (plugins/beach): on the back, one arm over the eyes, a knee up that comes down and goes
// up again now and then, the other hand on the belly.
function sunbathePose(p) {
  const P = lying(p, 2), k = held(p, 0.15, 0.55);
  onBelly(P, 'L');
  arm(P, 'R', -112, 68.8, 0.56, -118.8, -20);
  setR(P, 'thighR', -34 * DEG * (0.4 + 0.6 * k), 0, 0); setR(P, 'shinR', 64 * DEG * (0.4 + 0.6 * k), 0, 0);
  // the chin a little down onto the chest, as on a towel: with the neck straight the back of it shows over the collar
  setR(P, 'head', 0, 8 * DEG, 0); setR(P, 'neck', 14 * DEG, 0, 0);
  setR(P, 'pelvis', -Math.PI / 2, 0, 0);   // on the back: a street clip lays itself down, nothing puts it on a bed
  return P;
}
// Breaststroke (plugins/beach), face down in the water: the arms reach forward together and sweep out and back,
// the legs draw up and kick out, the head lifts for a breath as the arms pull.
function swimPose(p) {
  const P = lying(p, 0), s = Math.sin(TAU * p), pull = 0.5 + 0.5 * s, kick = 0.5 - 0.5 * Math.cos(TAU * p);
  setR(P, 'pelvis', Math.PI / 2, 0, 0);   // flat on the front: a street clip lays itself down
  for (const side of ['L', 'R']) {
    const sg = side === 'L' ? -1 : 1;
    arm(P, side, -150 + 70 * pull, sg * (10 + 40 * pull), sg * (0.15 + 0.35 * pull), -20 - 70 * pull, -6);
    setR(P, 'thigh' + side, -40 * DEG * kick, 0, sg * -14 * DEG * kick);
    setR(P, 'shin' + side, 90 * DEG * kick, 0, 0);
  }
  setR(P, 'neck', -18 * DEG * pull, 0, 0); setR(P, 'head', -26 * DEG * pull, 0, 0);
  return P;
}

// ── On their feet, doing something: what an emote line says they're doing (client/shared/npc-acts.js),
// or the work they're at. There are no props: the hands do what they would with them. ──
// Wiping a counter: leant over it, the right hand going round in circles and the left flat on the top.
function wipePose(p) {
  const P = stance(p), c = Math.cos(3 * TAU * p), s = Math.sin(3 * TAU * p), up = bump(p, 0.8, 0.05);
  setR(P, 'spine', 8 * DEG, 0, 0); setR(P, 'chest', 10 * DEG, 0, 0);
  arm(P, 'R', -38 + 7 * c, 22 + 14 * s, -0.12, -48 + 8 * s, 10);
  arm(P, 'L', -32, -12, 0.1, -42, 12);
  setR(P, 'head', (18 - 20 * up) * DEG, 8 * DEG * up, 0);
  return P;
}
// A glass held up in the left hand, the cloth turning in it.
function polishPose(p) {
  const P = stance(p), tw = Math.sin(8 * TAU * p), up = bump(p, 0.7, 0.06);
  arm(P, 'L', -20, -30, 0.05, -96, -10);
  arm(P, 'R', -22, 40, -0.02, -88 + 6 * Math.sin(4 * TAU * p), -10, 25 * tw);
  setR(P, 'head', (20 - 16 * up) * DEG, 10 * DEG * up, 0);
  return P;
}
// ── Behind a bar. What a bartender does between customers and for them (ACTOR_IDLES.bar), and what an emote line
// says they're doing ("pours without being asked"). The bottle, the tin and the glass are gl/figure-reach.js's.
// A pour: the right hand down to the speed rail for the bottle, up over the glass the left hand steadies on the
// bar, a long pour with the bottle lifting as it goes, a snap upright, and the bottle back in the rail.
function pourPose(p) {
  const P = stance(p), up = held(p, 0.08, 0.8), tip = smooth(0.3, 0.4, p) * (1 - smooth(0.66, 0.74, p)), lift = bump(p, 0.52, 0.07);
  const dip = bump(p, 0.04, 0.035) + bump(p, 0.93, 0.035), steady = held(p, 0.2, 0.76);
  setR(P, 'spine', (6 + 8 * dip) * DEG, 0, 0); setR(P, 'chest', 4 * DEG, -6 * DEG * up, 0);
  arm(P, 'R', -10 - 38 * up - 18 * lift + 8 * dip, 20 * up, -0.1 - 0.08 * up, -18 - 40 * up + 10 * lift, -8, -80 * tip);
  arm(P, 'L', -12 - 38 * steady, -16 * steady, 0.07 + 0.03 * steady, -22 - 22 * steady, -10);
  setR(P, 'head', (8 + 14 * up) * DEG, -8 * DEG * up, 0);
  return P;
}
// Shaking a cocktail: the tin up by the right shoulder in both hands, shaken hard, then down over the bar to strain.
function shakeTinPose(p) {
  const P = stance(p), k = held(p, 0.06, 0.7), s = k * Math.sin(9 * TAU * p), strain = heldOut(p, 0.76) * (1 - k);
  arm(P, 'R', -20 - 80 * k - 30 * strain + 10 * s, 30 * k + 16 * strain, -0.14 - 0.24 * k, -40 - 78 * k - 20 * strain + 16 * s, -10, -60 * strain);
  arm(P, 'L', -20 - 78 * k - 24 * strain + 10 * s, -72 * k - 16 * strain, 0.02, -40 - 84 * k - 16 * strain + 16 * s, -14);
  setR(P, 'chest', 3 * DEG * s, 10 * DEG * k, 0); setR(P, 'head', (4 + 14 * strain) * DEG, -6 * DEG * k, 3 * DEG * s);
  return P;
}
// Pulling a pint: the right hand up to the tap's handle and drawing it down toward them, the left holding the glass
// tipped under the spout and levelling it as it fills.
function tapPullPose(p) {
  const P = stance(p), k = held(p, 0.08, 0.82), pull = smooth(0.24, 0.34, p) * (1 - smooth(0.7, 0.8, p)), fill = smooth(0.3, 0.75, p);
  setR(P, 'spine', 6 * DEG * k, 0, 0);
  arm(P, 'R', -12 - 70 * k + 18 * pull, 20 * k, -0.12, -14 - 40 * k - 40 * pull, -6 + 20 * pull);
  arm(P, 'L', -12 - 52 * k, -12 * k, 0.08, -20 - 22 * k, -8, 35 * k * (1 - fill));
  setR(P, 'head', (10 + 12 * k) * DEG, 0, 0);
  return P;
}
// A bottle held up against the light and turned, the head back to read how much is left in it.
function checkBottlePose(p) {
  const P = stance(p), k = held(p, 0.1, 0.78), turn = Math.sin(2 * TAU * p) * k;
  arm(P, 'R', -12 - 118 * k, 30 * k, -0.1 - 0.08 * k, -12 - 70 * k, -10, 30 * turn);
  armTo(P, 'L', 'hipL');
  setR(P, 'neck', -10 * DEG * k, 0, 0); setR(P, 'head', -16 * DEG * k, 10 * DEG * turn, 6 * DEG * k);
  return P;
}
// A drink sent down the bar: a lean and a reach along the top, a flick of the wrist, and the head after it.
function slideGlassPose(p) {
  const P = stance(p), reach = held(p, 0.08, 0.5), push = smooth(0.32, 0.42, p) * (1 - smooth(0.62, 0.8, p)), look = smooth(0.35, 0.5, p) * (1 - smooth(0.8, 0.95, p));
  setR(P, 'spine', (6 + 14 * reach) * DEG, 0, 0); setR(P, 'chest', 6 * DEG * reach, 18 * DEG * push, 0);
  arm(P, 'R', -20 - 50 * reach - 10 * push, 10 + 40 * push, -0.1 - 0.25 * push, -40 + 30 * reach + 10 * push, 10);
  arm(P, 'L', -18 - 30 * reach, -20, 0.08, -60, -8);
  setR(P, 'head', 14 * DEG * reach, 30 * DEG * look, 0);
  return P;
}
// At the hob: a hand stirring in small circles, the other on the pan's handle.
function stirPose(p) {
  const P = stance(p), c = Math.cos(4 * TAU * p), s = Math.sin(4 * TAU * p);
  setR(P, 'chest', 8 * DEG, 0, 0);
  arm(P, 'R', -32 + 5 * c, 20 + 10 * s, -0.1, -55, -4);
  arm(P, 'L', -28, -15, 0.12, -50, -6);
  setR(P, 'head', 22 * DEG, 0, 0);
  return P;
}
// Bent into a cupboard or a fridge, both hands going through it, and straight again.
function rummagePose(p) {
  const P = stance(p, false), k = held(p, 0.08, 0.78), w = Math.sin(5 * TAU * p);
  setR(P, 'spine', 22 * DEG * k, 0, 0); setR(P, 'chest', 12 * DEG * k, 0, 0);
  // bent over: the knees give and the hips go back over the heels to balance the lean
  plant(P, IDLE_FEET, { weight: 0.4, sink: 0.035 * k, dz: -0.04 * k });
  arm(P, 'R', -12 - 48 * k, 15 * k, -0.08, -14 - 16 * k + 10 * w * k, -6);
  arm(P, 'L', -12 - 44 * k, -15 * k, 0.08, -14 - 18 * k - 10 * w * k, -6);
  setR(P, 'head', 15 * DEG * k, 8 * DEG * w * k, 0);
  return P;
}
// AT THE FRIDGE (plugins/roomstage npc-life.js USE_STEPS 'cold'). The door's on the left hand: room-stage.js
// plays the '…R' mirror when its hinge is on their right. Opening: the left hand out to the handle, then
// carried out to the side as the door swings with it, and the first of the lean in.
function fridgeOpenPose(p) {
  const P = stance(p), k = smooth(0, 0.35, p), o = smooth(0.35, 0.9, p), lean = smooth(0.55, 1, p);
  arm(P, 'L', -12 - 52 * k + 4 * o, -6 * k + 16 * o, 0.08 + 0.04 * k + 0.34 * o, -12 - 42 * k + 26 * o, -10);
  setR(P, 'spine', 10 * DEG * lean, 0, 0); setR(P, 'chest', 4 * DEG * lean, 0, 0);
  setR(P, 'head', (6 + 10 * lean) * DEG, 0, 0);
  return P;
}
// Stood in the open door with a hand on its top, leant in from the hips, looking the shelves over top to bottom
// and side to side, the other hand going in after something halfway through and coming out again.
function fridgeLookPose(p) {
  const P = stance(p, false), scan = 0.5 + 0.5 * Math.sin(TAU * p - Math.PI / 2), side = Math.sin(2 * TAU * p);
  const k = held(p, 0.45, 0.72), w = Math.sin(6 * TAU * p) * k;
  setR(P, 'spine', 16 * DEG, 0, 0); setR(P, 'chest', 8 * DEG, 0, 0);
  plant(P, IDLE_FEET, { weight: 0.4, sink: 0.025, dz: -0.035 });
  arm(P, 'L', -56, 16, 0.42, -16, -12);
  arm(P, 'R', -10 - 58 * k, 14 * k, -0.08 - 0.02 * k, -14 - 12 * k + 8 * w, -6);
  setR(P, 'neck', (4 + 8 * scan) * DEG, 0, 0);
  setR(P, 'head', (4 + 18 * scan) * DEG, 12 * DEG * side * (1 - k), 0);
  return P;
}
// UNDER THE SHOWER: both hands in the hair with the head tipped back into the water, then soaping the arms and
// chest with the head down, and the hair again.
function showerPose(p) {
  const P = stance(p), hair = held(p, 0.04, 0.4), body = held(p, 0.5, 0.84), w = Math.sin(7 * TAU * p);
  arm(P, 'R', -10 - 140 * hair - 34 * body, 22 * hair + 62 * body, -0.08 - 0.32 * hair, -14 - 112 * hair - 76 * body + 10 * w * (hair + body), -8);
  arm(P, 'L', -10 - 138 * hair - 18 * body, -22 * hair - 30 * body, 0.08 + 0.32 * hair, -14 - 110 * hair - 52 * body - 10 * w * hair, -8);
  setR(P, 'chest', (-3 * hair + 6 * body) * DEG, 4 * DEG * w * body, 0);
  setR(P, 'neck', (-10 * hair + 8 * body) * DEG, 0, 0); setR(P, 'head', (-14 * hair + 14 * body) * DEG, 6 * DEG * w * hair, 0);
  return P;
}
// At the sink: both hands low in front, rubbing.
// Behind bars (plugins/jail lockup.js): the weight on one hip, a hand round a bar either side, one a bit higher than the
// other, looking down the gangway one way and then the other. The bars are 25 cm apart and 37 cm ahead of where he's
// stood (`flags.lockup` `bars`), 9.5 cm to his left and 15.5 to his right, and a palm closes 3 cm outside its bar. With
// his weight on one hip these land 12.5 cm to the left and 19 to the right. ⚠ Any nearer his middle, and `reach` finds
// an arm with the elbow stuck out and the palm turned up.
const BAR_L = [0.155, 0.05, 0.3], BAR_R = [-0.155, -0.03, 0.35];
function holdBarsPose(p) {
  const P = hipPose(p), a = held(p, 0.06, 0.4), b = held(p, 0.56, 0.84), turn = a - 0.8 * b;
  reachTo(P, 'stand', 'L', BAR_L); reachTo(P, 'stand', 'R', BAR_R);
  setR(P, 'chest', 5 * DEG, 0, 0);
  setR(P, 'neck', 2 * DEG, 14 * DEG * turn, 0); setR(P, 'head', 5 * DEG, 22 * DEG * turn, 3 * DEG);
  return P;
}
function washPose(p) {
  const P = stance(p), r = Math.sin(5 * TAU * p);
  setR(P, 'chest', 10 * DEG, 0, 0);
  arm(P, 'R', -30, 35, -0.05, -62, -8, 15 * r); arm(P, 'L', -30, -35, 0.05, -62, -8, -15 * r);
  setR(P, 'head', 20 * DEG, 0, 0);
  return P;
}
// Leant on a counter on both forearms, looking about the room.
function counterPose(p) {
  const P = stance(p), look = Math.sin(TAU * p);
  setR(P, 'spine', 18 * DEG, 0, 0); setR(P, 'chest', 8 * DEG, 0, 0);
  arm(P, 'R', -12, 30, -0.12, -88, 6); arm(P, 'L', -12, -30, 0.12, -88, 6);
  setR(P, 'neck', -10 * DEG, 8 * DEG * look, 0); setR(P, 'head', -6 * DEG, 18 * DEG * look, 0);
  return P;
}
// Counting money: notes in the left hand, the right thumbing through them, the head down to it.
function countPose(p) {
  const P = stance(p), k = held(p, 0.05, 0.75), flick = k * Math.max(0, Math.sin(16 * TAU * p));
  arm(P, 'L', -18, -40, 0.1, -80, -20); arm(P, 'R', -20, 45, -0.1, -82, -15 + 15 * flick);
  setR(P, 'head', (25 - 18 * (1 - k)) * DEG, 0, 0);
  return P;
}
// Writing on a pad held against the waist.
function writePose(p) {
  const P = stance(p), up = bump(p, 0.7, 0.05);
  arm(P, 'L', -22, -55, 0.12, -85, -6);
  arm(P, 'R', -24, 50, -0.12, -88 + 4 * Math.sin(9 * TAU * p), -10 + 6 * Math.sin(14 * TAU * p));
  setR(P, 'head', (28 - 24 * up) * DEG, 0, 0);
  return P;
}
// Eating something out of the left hand: two bites a cycle, and chewing.
const biteK = (p) => smooth(0.1, 0.2, p) * (1 - smooth(0.26, 0.36, p)) + smooth(0.55, 0.65, p) * (1 - smooth(0.71, 0.81, p));
function eatPose(p) {
  const P = stance(p);
  arm(P, 'L', -20, -35, 0.08, -86, -12);
  handToMouth(P, biteK(p));
  setR(P, 'head', (6 - 4 * biteK(p)) * DEG, 6 * DEG * Math.sin(TAU * p), 0);
  return P;
}
const chewK = (p) => 0.14 * Math.abs(Math.sin(6 * TAU * p)) * (1 - biteK(p));
// Squatting on the heels at a camping stove on the floor: knees apart, the right hand stirring the pan low in
// front, the left forearm on the knee, and now and then a lean in to look. The soles find the floor (room-people.js).
function squatStirPose(p) {
  const P = stance(p, false), c = Math.cos(3 * TAU * p), s = Math.sin(3 * TAU * p), look = held(p, 0.55, 0.8);
  // down on the haunches over feet a little apart and turned out, the heels just up, the hips back behind them
  plant(P, { L: { x: 0.17, z: 0.08, turn: 22, heel: 10 }, R: { x: -0.16, z: 0.03, turn: 18, heel: 12 } }, { weight: 0.55, sink: 0.5, dz: -0.1 });
  setR(P, 'spine', (24 + 6 * look) * DEG, 0, 0); setR(P, 'chest', 10 * DEG, 0, 0);
  arm(P, 'R', -48 + 6 * c, 18 + 10 * s, -0.12, -38, -6);
  arm(P, 'L', -40, -18, 0.2, -52, -8);
  setR(P, 'neck', 6 * DEG, 0, 0); setR(P, 'head', (16 + 8 * look) * DEG, 4 * DEG * s, 0);
  return P;
}
// THE MANHOLE (freelook-view.js drainShot): down on the haunches over a lid half a metre in front, the fingers into
// its lifting slots, a heave that rocks it out of its seat, then a drag off to your right with the weight going over,
// and up again. Once, over DRAIN_LIFT_S.
function liftLidPose(p) {
  const P = stance(p, false), down = smooth(0, 0.2, p) * (1 - smooth(0.86, 1, p)), heave = bump(p, 0.42, 0.05);
  const drag = smooth(0.5, 0.78, p) * (1 - smooth(0.86, 1, p));
  plant(P, { L: { x: 0.2, z: 0.02, turn: 16, heel: 8 * down }, R: { x: -0.2, z: -0.02, turn: 14, heel: 10 * down } },
    { weight: 0.5 - 0.15 * drag, sink: 0.45 * down - 0.06 * heave, dz: -0.12 * down });
  setR(P, 'spine', (30 * down - 8 * heave) * DEG, -10 * DEG * drag, 0); setR(P, 'chest', (14 * down - 4 * heave) * DEG, -14 * DEG * drag, 0);
  // both hands low and forward, out at the lid's rim; dragged round to the right as it slides
  arm(P, 'R', -60 * down + 6 * heave, 14 - 20 * drag, -0.2 - 0.25 * drag, -18 * down, -20);
  arm(P, 'L', -64 * down + 6 * heave, -14 - 18 * drag, 0.2 - 0.1 * drag, -20 * down, -20);
  setR(P, 'neck', 8 * DEG * down, 0, 0); setR(P, 'head', (18 * down - 10 * heave) * DEG, -12 * DEG * drag, 0);
  return P;
}
// Down a ladder, facing it: hand over hand on the rungs above the head, a knee up and the foot feeling for the next rung
// below, the other leg straightening. The drop itself is the shot's (z), so this climbs in place. One cycle is two rungs.
function climbDownPose(p) {
  const P = stance(p, false), s = Math.sin(TAU * p), c = Math.cos(TAU * p);
  for (const side of ['L', 'R']) {
    const sg = side === 'L' ? 1 : -1, k = 0.5 + 0.5 * s * sg;   // this side's reach, 0..1
    arm(P, side, -150 + 30 * k, sg * -6, sg * 0.18, -40 - 40 * k, -10);
    setR(P, 'thigh' + side, (-12 - 48 * (1 - k)) * DEG, 0, sg * 4 * DEG);
    setR(P, 'shin' + side, (14 + 70 * (1 - k)) * DEG, 0, 0);
    setR(P, 'foot' + side, 10 * DEG * (1 - k), 0, 0);
  }
  setR(P, 'spine', 6 * DEG, 0, 2 * DEG * c); setR(P, 'chest', 4 * DEG, 3 * DEG * s, 0);
  setR(P, 'neck', 10 * DEG, 0, 0); setR(P, 'head', 14 * DEG, 6 * DEG * c, 0);
  return P;
}
// Sat on a floor with the legs out along it, and over its phase laid back flat (into the Collapse's pipe, freelook-view.js
// owPipeTick): the pelvis tips back and the thighs turn the other way, so the legs stay along the floor while the back
// goes down. The arms hang to the floor at the sides. (The chair's sit clip, leant back whole, put the hips half a
// metre up off the bore's floor and the head through its roof.)
function sitFloorPose(p) {
  const P = newPose(), r = 84 * DEG * p;
  P.root[1] = -0.82;
  setR(P, 'pelvis', -r, 0, 0);
  for (const sd of ['L', 'R']) {
    setR(P, 'thigh' + sd, -86 * DEG + r, 0, sd === 'L' ? 5 * DEG : -5 * DEG);
    setR(P, 'shin' + sd, 6 * DEG, 0, 0);
    setR(P, 'foot' + sd, -8 * DEG, 0, 0);
  }
  setR(P, 'spine', 6 * DEG * (1 - p), 0, 0);
  // chin down a little as you go back, to keep your feet in sight
  setR(P, 'neck', 10 * DEG * p, 0, 0); setR(P, 'head', (6 + 22 * p) * DEG, 0, 0);
  armTo(P, 'L', 'hangL'); armTo(P, 'R', 'hangR');
  return P;
}
// A laugh: the head back, the shoulders going, a hand to the belly.
const laughK = (p) => held(p, 0.08, 0.56);
function laughPose(p) {
  const P = stance(p), k = laughK(p), sh = Math.sin(14 * TAU * p);
  arm(P, 'L', -12 * k - 2, -50 * k, 0.07 + 0.08 * k, -12 - 58 * k, -8);
  arm(P, 'R', -2, 0, -0.07, -12, -6);
  setR(P, 'chest', (-6 * k + 2.5 * k * sh) * DEG, 0, 0);
  setR(P, 'neck', -6 * DEG * k, 0, 0); setR(P, 'head', (-12 * k + 3 * k * sh) * DEG, 6 * DEG * k, 0);
  return P;
}
// THE CLONEJACKER'S PARTY TRICK: the soldering iron in the right hand, the bare end of a lead off the battery on the
// hip in the left, brought up together in front of the chest. A look down, a touch, another, a long one, and the
// sparks go (gl/bestiary.js reads wireSparkK for them); then the head goes back for a laugh, the shoulders going, the
// hands apart. Down again and a rest, the hands low in front. 'wireSpark' stands; 'wireSparkLean' does it with its
// back on a wall (the lurkers in an alley, plugins/streetfoes foe_lurk).
export const WIRE_DUR = 12;
const wireEnv = (p, s, a, h, o) => {
  const t = ((p * WIRE_DUR - s) % WIRE_DUR + WIRE_DUR) % WIRE_DUR;
  return t < a ? smooth(0, 1, t / a) : t < a + h ? 1 : t < a + h + o ? 1 - smooth(0, 1, (t - a - h) / o) : 0;
};
const wireG = (p, c, w) => { let d = p * WIRE_DUR - c; d -= Math.round(d / WIRE_DUR) * WIRE_DUR; return Math.exp(-0.5 * (d / w) * (d / w)); };
// How hard the two ends are touching at phase p, 0..1: two quick dabs and a long one
export function wireSparkK(p) { return Math.max(wireG(p, 2.5, 0.09), wireG(p, 3.1, 0.08), wireEnv(p, 3.6, 0.12, 0.45, 0.15)); }
const wireLaughK = (p) => wireEnv(p, 4.4, 0.25, 2.4, 0.7);
function wireArms(P, p) {
  const up = wireEnv(p, 1.0, 0.9, 5.8, 1.1), lf = wireLaughK(p), k = wireSparkK(p), sh = Math.sin(TAU * p * WIRE_DUR * 2.6) * lf;
  // up from low in front (the rest) to the two hands meeting under the chin, and back out a little to laugh
  const mx = (a, b) => a + (b - a) * up, apart = 0.55 * lf;
  arm(P, 'R', mx(-1, -48) + 4 * sh, mx(34.6, 38 + 5 * k) * (1 - apart) + 18 * apart, mx(-0.13, -0.1), mx(-86.3, -82 - 5 * k) * (1 - 0.3 * apart), mx(-4.6, -10), mx(19, 24));
  arm(P, 'L', mx(-1.7, -44) + 4 * sh, mx(-37.1, -36 - 5 * k) * (1 - apart) - 18 * apart, mx(0.123, 0.1), mx(-89.4, -80 - 5 * k) * (1 - 0.3 * apart), mx(2.3, -12), mx(-18.8, -22));
  // the head down over the hands, then back on the laugh; the shoulders shake with it
  const look = up * (1 - lf);
  setR(P, 'chest', (3 * look - 10 * lf + 3 * sh) * DEG, 0, 0);
  setR(P, 'neck', (8 * look - 10 * lf) * DEG, 0, 0);
  setR(P, 'head', (20 * look - 22 * lf + 4 * sh - 4 * k) * DEG, 5 * DEG * lf, 4 * DEG * lf);
  return P;
}
function wireSparkPose(p) { return wireArms(stance(p), p); }
function wireSparkLeanPose(p) {
  const P = leanBody(p, true);
  for (const b of ARMS) zeroR(P, b);
  return wireArms(P, p);
}
const wireFace = (p) => ({ open: 0.5 * wireLaughK(p) * (0.7 + 0.3 * Math.sin(TAU * p * WIRE_DUR * 2.6)), shut: 0.35 * wireSparkK(p) });
// A shrug: the forearms out, palms up, the head on one side.
function shrugPose(p) {
  const P = stance(p), k = held(p, 0.15, 0.45);
  arm(P, 'R', -2 - 8 * k, -25 * k, -0.07 - 0.2 * k, -12 - 68 * k, -6, -30 * k);
  arm(P, 'L', -2 - 8 * k, 25 * k, 0.07 + 0.2 * k, -12 - 68 * k, -6, 30 * k);
  setR(P, 'chest', -3 * DEG * k, 0, 0); setR(P, 'head', 4 * DEG * k, 0, 10 * DEG * k);
  return P;
}
// ── Show business: what a script's stage directions ask of somebody on a set (client/shared/npc-acts.js). ──
// Pointing: the right arm out at something, a jab on the word.
function pointPose(p) {
  const P = stance(p), k = held(p, 0.12, 0.7), jab = 4 * bump(p, 0.35, 0.05);
  arm(P, 'R', -2 - 78 * k - jab, 0, -0.07 - 0.06 * k, -12 + 8 * k, -2);
  setR(P, 'chest', 0, -6 * DEG * k, 0); setR(P, 'head', 0, -8 * DEG * k, 0);
  return P;
}
// Both hands brought up in front of you, palms up, and held there to be looked at: the In Between's first look at
// your own hands as you're printed (cine-cam.js ARRIVAL_SHOTS). Played once; up in under a second, then holds,
// breathing. The forearms are turned over about their own length (the hand's Y, supination: negative on the right),
// so the palms face the sky and the thumbs point out; a turn about the hand's Z only tips it sideways.
function handsOutPose(p) {
  const P = stance(p), k = held(p, 0.01, 0.98), br = 1.2 * Math.sin(TAU * 2 * p) * k;
  arm(P, 'R', -2 - 52 * k + br, -4 * k, -0.07 - 0.1 * k, -12 - 38 * k, -8 - 6 * k);
  arm(P, 'L', -2 - 52 * k + br, 4 * k, 0.07 + 0.1 * k, -12 - 38 * k, -8 - 6 * k);
  setR(P, 'handR', 0, -90 * DEG * k, 0); setR(P, 'handL', 0, 90 * DEG * k, 0);
  setR(P, 'chest', 4 * DEG * k, 0, 0); setR(P, 'head', 18 * DEG * k, 0, 0);
  return P;
}
// Touching the holosign on the podium (lattice-surge.js SURGE_SHOTS): you've walked up square to its reader
// (freelook-view.js owWalkStart). The right hand comes up and out, turning palm down as it goes, slows over the print,
// and lays flat on it at p 0.6 (SURGE.palm), the shoulder giving a little push down into it and the head bowed to
// watch; it's held there pressed when the surge hits (p 0.84). The left hand stays low. Played once over 2.2 s.
function touchSignPose(p) {
  const P = stance(p), k = held(p, 0.0, 2) * smooth(0, 0.5, p), over = smooth(0.32, 0.55, p), press = smooth(0.52, 0.62, p);
  const push = 1.0 * bump(p, 0.62, 0.04);   // the weight going into the palm as it lands
  arm(P, 'R', -4 - 50 * k + 6 * over - 7 * press - push * 6, -12 * k, -0.07 + 0.05 * k, -14 - 30 * k + 20 * over + 14 * press, -8 + 30 * k + 8 * press);
  setR(P, 'handR', 0, 80 * DEG * k, 0);
  arm(P, 'L', -4 - 6 * k, 4 * k, 0.09, -16 - 8 * k, -8);
  setR(P, 'chest', (6 * k + 6 * press + push * 3) * DEG, 6 * DEG * k, 0); setR(P, 'spine', (3 * k + 4 * press) * DEG, 0, 0);
  setR(P, 'head', (16 * k + 6 * press) * DEG, -4 * DEG * k, 0);
  return P;
}
// The lattice going into you (lattice-surge.js, from SURGE.hit): every muscle at once. The back arches and the head
// snaps back, the arms are thrown up and out stiff with the fingers spread, the knees give, and the whole body buzzes
// hard and dies down over half a second. Then you come back over, hunched, the hands drawn in to the chest still
// trembling, and look at them, and straighten. The step back is surgeStep's, not this. Played once over 2.6 s.
const joltK = (p) => smooth(0, 0.025, p) * (1 - smooth(0.12, 0.34, p));
function latticeJoltPose(p) {
  const P = stance(p, false), j = joltK(p), buzz = Math.exp(-p * 7) * smooth(0, 0.02, p);
  const hz = (f, ph = 0) => Math.sin(TAU * f * p + ph);
  const tr = buzz * hz(46), tr2 = buzz * hz(39, 1.7), shake = 0.25 * smooth(0.2, 0.4, p) * (1 - smooth(0.75, 1, p)) * hz(22, 0.4);
  const hunch = smooth(0.18, 0.4, p) * (1 - smooth(0.7, 0.98, p)), look = smooth(0.3, 0.45, p) * (1 - smooth(0.72, 0.95, p));
  plant(P, IDLE_FEET, { weight: 0.5, sink: 0.07 * j + 0.04 * hunch, dz: -0.02 * j });
  setR(P, 'spine', (-14 * j + 14 * hunch + 3 * tr) * DEG, 0, 2 * DEG * tr2);
  setR(P, 'chest', (-12 * j + 10 * hunch) * DEG, 3 * DEG * tr, 0);
  setR(P, 'neck', (-12 * j + 4 * hunch) * DEG, 0, 0);
  setR(P, 'head', (-20 * j + 14 * look + 4 * tr2) * DEG, 4 * DEG * tr, 3 * DEG * tr);
  // up and out and rigid at the hit; in to the chest after, held there trembling
  for (const s of ['R', 'L']) {
    const sg = s === 'L' ? 1 : -1, t = s === 'L' ? tr2 : tr;
    arm(P, s, -2 - 110 * j - 50 * hunch + 8 * t + 3 * shake, sg * (-10 * j + 14 * hunch), sg * (0.07 + 0.55 * j + 0.05 * hunch),
      -14 + 8 * j - 95 * hunch + 10 * t + 4 * shake, -8 - 30 * j + 8 * t, sg * 10 * hunch);
  }
  return P;
}
// Reaching out for the X-90 on the podium's cradle and taking it (freelook-view.js owHeldPodium 'take', cine-cam.js
// TAKE_SHOTS): the right arm goes out nearly straight to the cradle at chest height, the body leaning after it, holds
// a beat as the fingers close, draws it back in front of your face and turns it over at the wrist, then lowers it to
// the hand it's carried in. Played once over 6 s; the phases are TAKE_GRAB and EXAMINE's in freelook-view.js.
function reachTakePose(p) {
  const P = stance(p);
  // (held out at the cradle till 0.33, 2 s: it lands on the palm and the fingers close on it, TAKE_LAND/TAKE_GRAB)
  const out = smooth(0, 0.14, p) * (1 - smooth(0.33, 0.45, p)), near = smooth(0.33, 0.45, p) * (1 - smooth(0.78, 0.93, p));
  const low = smooth(0.78, 0.93, p), turn = near * Math.sin(p * 6 * 0.85);
  const f = -2 - 74 * out - 54 * near - 30 * low, el = -12 + 6 * out - 70 * near - 44 * low;
  // (arm() needs the elbow and wrist: left out, they're NaN, and setR adds to them, so the forearm and hand were lost)
  // (it ends on holdOut's bottom, wrist turn included, so the keep takes over from here without a jump)
  arm(P, 'R', f, -10 * near - 4 * low, -0.07 - 0.06 * out - 0.03 * near, el, -6 + 14 * out + 2 * low);
  setR(P, 'handR', 0, (-30 * out - 70 * near - 20 * low + 45 * turn) * DEG, 0);
  setR(P, 'chest', 7 * DEG * out, 5 * DEG * out, 0);
  return P;
}
// It held out to use (owHeldPodium 'carve'): `p` is how far it's raised, not time (the carve drives it: 0 carried low
// in front of you, gripped thumb up like a remote, 1 the arm out at the sign with the wrist turned to point it).
function holdOutPose(p) {
  const P = stance(0), k = clamp01(p);
  arm(P, 'R', -32 - 50 * k, -4 * (1 - k), -0.08 - 0.04 * k, -56 + 48 * k, -4 - 6 * k);
  setR(P, 'handR', 0, (-20 + 10 * k) * DEG, 0);
  setR(P, 'chest', 4 * DEG * k, 6 * DEG * k, 0);
  return P;
}
// One hand brought up in front of you, back of it toward you, and turned over to show the palm: the podium's print
// (room-podium.js), played on ONE arm through `opt.arms` (actorSkinAt) while the other does something else. Both sides
// are posed here, mirrored, so either arm can take it. Up by 0.3, turned over between 0.35 and 0.7, then held, breathing.
function handTurnPose(p) {
  const P = stance(p), up = smooth(0, 0.3, p), turn = smooth(0.35, 0.7, p), br = 1.2 * Math.sin(TAU * 2 * p) * up;
  for (const s of ['L', 'R']) {
    const sg = s === 'L' ? 1 : -1;
    arm(P, s, -2 - 58 * up + br, sg * (6 * up), sg * (0.07 + 0.06 * up), -12 - 58 * up, -10 * up, sg * 6 * up);
    setR(P, 'hand' + s, 0, sg * (-10 * up + 110 * turn) * DEG, 0);
  }
  return P;
}
// The In Between's first look at your own hands (cine-cam.js ARRIVAL_SHOTS, which times its camera to these phases):
// both come up slowly, a little uncertain, backs to you; a flinch as you take in what they're made of; then the left is
// brought in close and turned over, palm to you, while the right sinks; then the right, the same, the left sinking;
// then both go down to your sides, slowly, and hang there while you look at the rest of you. Played once. Nothing is
// ever quite still: the hands drift and the breath moves the forearms.
function handsWonderPose(p) {
  const P = stance(p);
  const up = smooth(0.0, 0.12, p) * (1 - smooth(0.70, 0.83, p));          // both hands raised at all
  const L = smooth(0.19, 0.27, p) * (1 - smooth(0.42, 0.50, p));          // the left brought in to the face
  const R = smooth(0.44, 0.52, p) * (1 - smooth(0.66, 0.74, p));          // then the right
  const fl = bump(p, 0.155, 0.018);                                        // the flinch
  const br = 1.4 * Math.sin(TAU * 3 * p), dr = (s) => 2.2 * Math.sin(TAU * (5 + s) * p + s);
  const side = (s, near, other) => {
    // up: forearms in front, the hands a little apart; near: in to about a forearm from the eyes; other: let sink
    const f = -2 - up * (48 + 6 * near - 8 * other) + br + dr(s === 'L' ? 0 : 1) * up + 6 * fl * up;
    const el = -12 - up * (42 + 32 * near - 8 * other) - 22 * fl * up;
    // a bent arm turned inward about the upper arm carries the forearm across, in front of the face
    const tw = (s === 'L' ? 1 : -1) * (6 * up - (s === 'L' ? 22 : 6) * near);
    const ab = (s === 'L' ? 1 : -1) * (0.08 * up - 0.05 * near + 0.05 * other);
    arm(P, s, f, tw, ab, el, -10 - 10 * near + 4 * fl, (s === 'L' ? -1 : 1) * 8 * near);
    // turned over as it's looked at: back to you at first, the palm by the end of its look
    const turn = near * (s === 'L' ? smooth(0.27, 0.37, p) : smooth(0.52, 0.62, p));
    setR(P, 'hand' + s, 0, (s === 'L' ? 1 : -1) * (20 * up + 90 * turn) * DEG, 0);
  };
  side('L', L, R); side('R', R, L);
  // the chest goes back on the flinch, the head follows whichever hand is up
  setR(P, 'chest', (5 * up - 7 * fl) * DEG, (8 * L - 8 * R) * DEG, 0);
  setR(P, 'neck', -4 * fl * DEG, 0, 0);
  setR(P, 'head', (16 * up - 6 * fl + 22 * smooth(0.74, 0.86, p)) * DEG, (14 * L - 14 * R) * DEG, (4 * L - 4 * R) * DEG);
  return P;
}
// ── A spray can (plugins/graffiti, the spray session: spray-session.js) ──
// Shaking it, the writer's way: the can up by the right shoulder and shaken hard, the forearm pumping, the chest
// rocking with it and a nod in the head on every other beat; the left hand loose at the side. Loops.
function sprayShakePose(p) {
  const P = stance(p), s = Math.sin(8 * TAU * p), bob = Math.abs(Math.sin(4 * TAU * p));
  setR(P, 'spine', 4 * DEG, -6 * DEG, 0);
  setR(P, 'chest', (2 + 2 * bob) * DEG, -10 * DEG, 2 * DEG * s);
  arm(P, 'R', -60 + 14 * s, 24, -0.2, -100 + 26 * s, -10 + 16 * s);
  arm(P, 'L', -8, -6, 0.1, -22, -6);
  setR(P, 'head', (6 + 5 * bob) * DEG, -12 * DEG, 0);
  return P;
}
// Spraying a wall: the right arm out at it at shoulder height, the nozzle sweeping in long arcs across and back
// with a smaller figure-of-eight over it, the body leaning in and turning with the hand, the head following the
// paint, and the left fist up by the chest for balance. Loops; never quite straight, never quite still.
function sprayPose(p) {
  const P = stance(p), a = Math.sin(2 * TAU * p), b = Math.sin(4 * TAU * p + 0.7), lean = 0.6 + 0.4 * Math.abs(a);
  setR(P, 'spine', (5 + 4 * lean) * DEG, (-8 + 14 * a) * DEG, 0);
  setR(P, 'chest', 3 * DEG, (-4 + 12 * a) * DEG, -3 * DEG * a);
  arm(P, 'R', -82 - 16 * b, 6 + 24 * a, -0.1 - 0.16 * a, -14 - 10 * b, -16 + 10 * b);
  arm(P, 'L', -26, -34, 0.16, -84, -10);
  setR(P, 'head', (-3 + 6 * b) * DEG, (-6 + 18 * a) * DEG, 0);
  return P;
}
// The arms flung wide, a showman's welcome.
function spreadPose(p) {
  const P = stance(p), k = held(p, 0.12, 0.72);
  arm(P, 'R', -2 - 30 * k, -10 * k, -0.07 - 1.1 * k, -12, -6, -20 * k);
  arm(P, 'L', -2 - 30 * k, 10 * k, 0.07 + 1.1 * k, -12, -6, 20 * k);
  setR(P, 'chest', -5 * DEG * k, 0, 0); setR(P, 'head', -6 * DEG * k, 0, 0);
  return P;
}
// A fist up and down on the table, hard, once.
// The slam has its beats: a small dip as he gathers himself, the arm drawn up and back with the shoulders
// turning into it, a fast drop to the table with the chest following through past it and a little bounce off,
// a hold, and a slow settle. Each is eased, so nothing starts or stops on a frame.
const slamGather = (p) => bump(p, 0.07, 0.05);
const slamUp = (p) => smooth(0.08, 0.32, p) * (1 - smooth(0.38, 0.45, p));
const slamHit = (p) => smooth(0.38, 0.45, p) * (1 - smooth(0.64, 0.92, p));
const slamBounce = (p) => bump(p, 0.48, 0.035);
function slamPose(p) {
  const P = stance(p), g = slamGather(p), up = slamUp(p), hit = slamHit(p), bo = slamBounce(p);
  // Drawn up, the elbow goes out from the side, the upper arm near level and the forearm up from it in an L (turned
  // as the flex turns it); then it comes down and in, so the fist lands in front of the middle, a little across.
  // (Raised forward with the elbow against the ribs, it read as a stiff arm lowered straight down.)
  arm(P, 'R', -2 + 10 * g - 43 * up - 42 * hit + 10 * bo, -70 * up + 25 * hit, -0.07 - 0.98 * up - 0.05 * hit,
    -12 - 18 * g - 93 * up - 18 * hit, -8 + 18 * up);
  // the other arm comes a little off the side with the effort
  arm(P, 'L', -2 - 14 * up - 6 * hit, 0, 0.07 + 0.08 * up, -12 - 22 * up, -6);
  setR(P, 'chest', (14 * hit - 4 * up + 3 * g - 3 * bo) * DEG, (-9 * up + 6 * hit) * DEG, 0); setR(P, 'head', (10 * hit - 6 * up - 4 * bo) * DEG, 0, 0);
  return P;
}
// Something held up over the head for the camera to see.
function holdupPose(p) {
  const P = stance(p), k = held(p, 0.1, 0.78);
  arm(P, 'R', -2 - 150 * k, 0, -0.07 - 0.15 * k, -12 + 2 * k, -10);
  setR(P, 'neck', -6 * DEG * k, 0, 0); setR(P, 'head', -12 * DEG * k, 0, 0);
  return P;
}
// Both biceps, squeezed on a pulse. The upper arm turns so the elbow bends the forearm up, not forward.
const FLEX_TW = 85;
function flexPose(p) {
  const P = stance(p), k = held(p, 0.12, 0.76), pulse = 6 * k * Math.max(0, Math.sin(6 * TAU * p));
  arm(P, 'R', -2 - 10 * k, -FLEX_TW * k, -0.07 - 1.25 * k, -12 - 100 * k - pulse, -14);
  arm(P, 'L', -2 - 10 * k, FLEX_TW * k, 0.07 + 1.25 * k, -12 - 100 * k - pulse, -14);
  setR(P, 'chest', -4 * DEG * k, 0, 0); setR(P, 'head', -4 * DEG * k, 0, 0);
  return P;
}
// Clapping in front of the chest.
// An acoustic guitar played standing (gl/room-held.js draws it): the left hand out on the neck at the chest, the
// right arm across the belly strumming over the sound hole, the head down to the fretboard and swaying with it.
function guitarPose(p) {
  const P = stance(p), k = 1, st = Math.sin(16 * TAU * p), sw = Math.sin(2 * TAU * p);
  setR(P, 'spine', 4 * DEG * k, 3 * DEG * sw * k, 0); setR(P, 'chest', 3 * DEG * k, -6 * DEG * k, 0);
  arm(P, 'L', -6 - 44 * k, 25 * k, 0.1 + 0.3 * k, -12 - 48 * k, -8, -20 * k);
  arm(P, 'R', -4 - 52 * k + 3 * st * k, 44 * k, -0.14 - 0.12 * k, -10 - 30 * k + 6 * st * k, -8 + 14 * st * k, -30 * k);
  setR(P, 'head', 16 * DEG * k, 14 * DEG * k, 5 * DEG * sw * k);
  return P;
}
function clapPose(p) {
  const P = stance(p), k = held(p, 0.06, 0.86), c = Math.abs(Math.sin(8 * TAU * p));
  arm(P, 'R', -2 - 38 * k, 50 * k, -0.07 - 0.08 * c * k, -12 - 58 * k, -8);
  arm(P, 'L', -2 - 38 * k, -50 * k, 0.07 + 0.08 * c * k, -12 - 58 * k, -8);
  return P;
}
// Out for something at arm's length (a button, a shoulder, a camera), and back.
function reachPose(p) {
  const P = stance(p), k = held(p, 0.1, 0.62);
  arm(P, 'R', -2 - 72 * k, 0, -0.07 - 0.08 * k, -12 + 2 * k, -4);
  setR(P, 'chest', 10 * DEG * k, -8 * DEG * k, 0); setR(P, 'head', 4 * DEG * k, 0, 0);
  return P;
}
// ── Two at once: plugins/roomstage npc-life.js PAIRS stands them face to face and plays one of these on both. ──
// A high five: the hand up by the head with the elbow bent, then pushed up and forward to meet the other's at the
// top, and down again. Face to face, one person's right hand is over the other's left, so whoever came over plays
// highFive (right) and the other highFiveL (left); gl/figure-reach.js puts both palms on the one point between them
// (its 'fiveR'/'fiveL' goals), so the hands meet whatever the bodies. The arm is never straight: a straight arm up
// at an angle reads as a salute.
function highFivePose(p, L = false) {
  const side = L ? 'L' : 'R', sg = L ? -1 : 1, P = stance(p), k = held(p, 0.08, 0.66);
  const hit = smooth(0.3, 0.42, p) * (1 - smooth(0.56, 0.72, p)), slap = bump(p, 0.43, 0.035);
  arm(P, side, -2 - (150 - 14 * hit) * k, 0, sg * (-0.07 + 0.17 * k), -12 - (74 - 52 * hit) * k, -8 - 22 * k + 14 * slap);
  setR(P, 'chest', (6 * hit + 3 * slap - 2 * k) * DEG, -sg * 8 * DEG * k, 0); setR(P, 'head', (-6 * k + 4 * hit) * DEG, 0, 0);
  return P;
}
const highFiveLPose = (p) => highFivePose(p, true);
// A fist bump: the fist drawn back to the hip, pushed out at chest height to meet the other's in the middle, a small
// bounce off it, and down. Right and left as the high five, onto gl/figure-reach.js's 'bumpR'/'bumpL'.
function fistBumpPose(p, L = false) {
  const side = L ? 'L' : 'R', sg = L ? -1 : 1, P = stance(p), k = held(p, 0.08, 0.7);
  const out = smooth(0.24, 0.4, p) * (1 - smooth(0.58, 0.74, p)), bo = bump(p, 0.45, 0.04);
  arm(P, side, -2 + (22 - 28 * out) * k, 0, sg * (-0.07 + 0.06 * k), -12 - (116 - 14 * out + 6 * bo) * k, -4);
  setR(P, 'chest', (3 * out - 2 * bo) * DEG, -sg * 6 * DEG * k, 0); setR(P, 'head', (4 * out) * DEG, 0, 0);
  return P;
}
const fistBumpLPose = (p) => fistBumpPose(p, true);
// A hug: both arms round somebody a head away, a lean in, the head to one side, a pat or two on the back.
function hugPose(p) {
  const P = stance(p), k = held(p, 0.06, 0.82), pat = Math.max(0, Math.sin(6 * TAU * p)) * smooth(0.35, 0.45, p) * k;
  arm(P, 'R', -2 - 80 * k, 12 * k, -0.07 - 0.22 * k, -12 - 48 * k - 10 * pat, -8);
  arm(P, 'L', -2 - 56 * k, -4 * k, 0.07 + 0.3 * k, -12 - 62 * k, -8);
  setR(P, 'chest', 10 * DEG * k, 0, 0); setR(P, 'neck', 6 * DEG * k, 0, 0); setR(P, 'head', 4 * DEG * k, 26 * DEG * k, 8 * DEG * k);
  return P;
}
// A handshake: the right hand out to the middle and pumped three times.
function shakePose(p) {
  const P = stance(p), k = held(p, 0.1, 0.7), pump = Math.sin(6 * TAU * p) * smooth(0.25, 0.32, p) * (1 - smooth(0.6, 0.66, p));
  arm(P, 'R', -2 - (44 + 7 * pump) * k, 48 * k, -0.07 + 0.14 * k, -12 - 34 * k, -6, -10 * k);
  setR(P, 'chest', 6 * DEG * k, -6 * DEG * k, 0); setR(P, 'head', 6 * DEG * k, 0, 0);
  return P;
}
// A toast: the bottle out and up to the middle, a clink, and a swig after.
function toastPose(p) {
  const P = stance(p), up = held(p, 0.06, 0.4), swig = held(p, 0.5, 0.82);
  arm(P, 'R', -2 - 82 * up - 50 * swig, 44 * up + 34 * swig, -0.07 - 0.06 * up, -12 - 30 * up - 104 * swig, -10);
  setR(P, 'head', (-4 * up - 16 * swig) * DEG, 0, 0); setR(P, 'chest', (4 * up - 4 * swig) * DEG, 0, 0);
  return P;
}
// ── At a party: plugins/outings scenes.js stands a group of friends together and plays one of these on each. ──
// Every one plants both feet (plant/footwork), and none is the mirror of itself: the drink is in the right hand.
//
// Dancing with friends over eight beats, smaller than a dancer's: a step-touch from foot to foot, the knees
// giving on each downbeat, the drink held up and out of the way in the right hand, the left forearm loose and
// bobbing, the shoulders going against the hips and the head nodding late.
function groovePose(p) {
  const P = stance(p, false), dip = onBeat(p, 8), s = Math.sin(4 * TAU * p), c = Math.cos(4 * TAU * p), w = onFeet(p, 8, 0.5);
  setR(P, 'pelvis', (2 + 3 * dip) * DEG, 6 * DEG * c, 0);
  footwork(P, w, { x: 0.12, z: 0.05, heel: 22, sink: 0.025 + 0.03 * dip, dx: 0.02 * (2 * w - 1), hike: 6 });
  setR(P, 'spine', (3 + 2 * dip) * DEG, -4 * DEG * c, -3 * DEG * s);
  setR(P, 'chest', 2 * DEG * Math.sin(4 * TAU * p - 1.2), -7 * DEG * c, -4 * DEG * s);
  arm(P, 'R', -58 + 6 * dip, 30, -0.22, -96 + 8 * s, -12);
  arm(P, 'L', -26 - 10 * dip, -30, 0.2 + 0.05 * s, -78 - 18 * dip, -10, -8 * s);
  setR(P, 'neck', (-2 + 4 * onBeat(p, 8, 3)) * DEG, 0, 0);
  setR(P, 'head', (3 * Math.sin(8 * TAU * p - 1.4)) * DEG, 8 * DEG * Math.cos(4 * TAU * p - 0.8), 5 * DEG * Math.sin(4 * TAU * p - 0.8));
  return P;
}
// A toast with the whole group: the weight onto the left foot as the drink goes up high into the middle, a
// clink at the top, the left hand on the hip throughout, then back over the right for a long swig, head back.
const toastUpK = (p) => held(p, 0.06, 0.38);
function toastUpPose(p) {
  const P = stance(p, false), up = toastUpK(p), clink = bump(p, 0.3, 0.025), swig = held(p, 0.52, 0.82);
  setR(P, 'pelvis', 1 * DEG, (4 * up - 3 * swig) * DEG, (3 * up - 3 * swig) * DEG);
  plant(P, IDLE_FEET, { weight: 0.3 + 0.38 * up - 0.2 * swig, dz: 0.015 * up, sink: 0.01 * swig });
  arm(P, 'R', -2 - 140 * up - 40 * swig + 6 * clink, 30 * up + 34 * swig, -0.07 - 0.12 * up, -12 - 22 * up - 108 * swig, -10 - 8 * clink);
  arm(P, 'L', 10, -40, 0.52, -92, -14);
  setR(P, 'spine', (2 * up - 3 * swig) * DEG, -4 * DEG * up, 2 * DEG);
  setR(P, 'chest', (5 * up - 6 * swig) * DEG, -6 * DEG * up, 0);
  setR(P, 'neck', (-6 * up - 6 * swig) * DEG, 0, 0); setR(P, 'head', (-10 * up - 18 * swig) * DEG, 4 * DEG * up, 4 * DEG * up);
  return P;
}
// Huddled in close, talking low: leant in from the hips over a forward left foot, the weight on it, the drink
// at the chest with the left arm folded under it, nodding along and looking from one face to the next.
function huddlePose(p) {
  const P = stance(p, false), s = Math.sin(TAU * p), nod = bump(p, 0.2, 0.05) + bump(p, 0.62, 0.06);
  setR(P, 'pelvis', 4 * DEG, -4 * DEG, 3 * DEG);
  plant(P, { R: { x: -0.1, z: -0.06, turn: 12 }, L: { x: 0.1, z: 0.1, turn: 6 } }, { weight: 0.68 + 0.04 * s, dz: 0.02 });
  setR(P, 'spine', 9 * DEG, 0, -2 * DEG); setR(P, 'chest', 8 * DEG, 3 * DEG * s, 0);
  arm(P, 'R', -24, 46, -0.16, -104, -12);
  arm(P, 'L', -16, -64, 0.17, -70, -10);
  setR(P, 'neck', -10 * DEG, 10 * DEG * s, 0);
  setR(P, 'head', (-2 + 8 * nod) * DEG, 22 * DEG * Math.sin(TAU * p + 0.4), 5 * DEG * Math.sin(TAU * p + 1.1));
  return P;
}
// Downing it: the feet set apart, the left hand on the hip, the bottle tipped up and the head going back further
// as it empties, the knees softening, then the bottle down and a gasp.
const chugK = (p) => held(p, 0.08, 0.72);
function chugPose(p) {
  const P = stance(p, false), k = chugK(p), deep = smooth(0.2, 0.7, p) * k, done = bump(p, 0.88, 0.05);
  setR(P, 'pelvis', (-2 * deep) * DEG, 3 * DEG, -2 * DEG);
  plant(P, { R: { x: -0.12, z: 0.0, turn: 10 }, L: { x: 0.13, z: 0.04, turn: 16 } }, { weight: 0.45, sink: 0.02 * deep + 0.03 * done, dz: -0.015 * deep });
  arm(P, 'R', -2 - 110 * k - 40 * deep, 40 * k, -0.07 - 0.1 * k, -12 - 118 * k + 30 * deep, -10 - 20 * deep);
  arm(P, 'L', 8, -42, 0.5, -90, -14);
  setR(P, 'spine', -4 * deep * DEG, 0, 0); setR(P, 'chest', (-6 * deep + 8 * done) * DEG, 0, 0);
  setR(P, 'neck', (-8 * k - 8 * deep) * DEG, 0, 0); setR(P, 'head', (-10 * k - 16 * deep + 10 * done) * DEG, 0, 3 * DEG);
  return P;
}
// Egging the drinker on over four beats: the right fist banged up on every beat, a bounce at the knees with it,
// the drink in the left, the head and chest jerked forward with each shout.
function chantPose(p) {
  const P = stance(p, false), b = onBeat(p, 4, 6), s = Math.sin(4 * TAU * p);
  setR(P, 'pelvis', 2 * DEG, -5 * DEG, 2 * DEG);
  plant(P, IDLE_FEET, { weight: 0.4 + 0.08 * s, sink: 0.012 + 0.03 * b });
  arm(P, 'R', -86 - 46 * b, 28, -0.2, -98 + 40 * b, -12);
  arm(P, 'L', -30, -46, 0.18, -82, -10);
  setR(P, 'spine', 3 * b * DEG, -3 * DEG, 0); setR(P, 'chest', (6 * b - 2) * DEG, -5 * DEG, 0);
  setR(P, 'head', (-6 + 8 * b) * DEG, 5 * DEG, 2 * DEG * s);
  return P;
}
// Laughing at somebody on the floor: bent forward with a hand braced on the left knee, the right pointing down at
// them, the shoulders going, and straightening up now and then to wipe an eye.
const pointLaughK = (p) => held(p, 0.06, 0.66);
function pointLaughPose(p) {
  const P = stance(p, false), k = pointLaughK(p), sh = Math.sin(14 * TAU * p) * k, wipe = heldOut(p, 0.72);
  setR(P, 'pelvis', 10 * DEG * k, -6 * DEG, 2 * DEG);
  plant(P, { R: { x: -0.12, z: -0.04, turn: 12 }, L: { x: 0.12, z: 0.1, turn: 8 } }, { weight: 0.62, sink: 0.05 * k + 0.01, dz: -0.04 * k });
  setR(P, 'spine', (14 * k + 2 * sh) * DEG, 0, 3 * DEG); setR(P, 'chest', (10 * k + 3 * sh) * DEG, -6 * DEG, 0);
  arm(P, 'L', -46 * k - 4, -20 * k, 0.12, -24 * k - 12, -6);
  arm(P, 'R', -2 - 64 * k - 60 * wipe, 6, -0.12, -12 - 8 * k - 110 * wipe, -6);
  setR(P, 'neck', -18 * DEG * k, 0, 0); setR(P, 'head', (-14 * k + 4 * sh + 6 * wipe) * DEG, 8 * DEG, 4 * DEG * k);
  return P;
}
// Wrapped up in one another off in a corner: close, an arm round their waist, the other hand on their chest, the
// head tilted in, the weight on one hip, swaying slowly together.
function canoodlePose(p) {
  const P = stance(p, false), s = Math.sin(TAU * p), s2 = Math.sin(2 * TAU * p + 0.5);
  setR(P, 'pelvis', 2 * DEG, 4 * DEG, -3 * DEG);
  plant(P, { R: { x: -0.09, z: 0.0, turn: 6 }, L: { x: 0.11, z: 0.08, turn: 14 } }, { weight: 0.34 + 0.08 * s, dz: 0.02 });
  setR(P, 'spine', 5 * DEG, 0, 3 * DEG); setR(P, 'chest', 6 * DEG, 4 * DEG * s, -2 * DEG);
  arm(P, 'R', -58, 42, -0.42, -82 + 6 * s2, -10, 10);
  arm(P, 'L', -50, -36, 0.1, -96 + 5 * s, -12);
  setR(P, 'neck', -6 * DEG, 0, 0); setR(P, 'head', (4 + 2 * s2) * DEG, 10 * DEG, 14 * DEG);
  return P;
}
// Arms round each other's shoulders, singing: the right arm up and over a neighbour's shoulder, the drink held up
// in the left, the whole body swaying from foot to foot over eight beats, the head back on the long notes.
const swayBelt = (p) => held(p, 0.4, 0.58) + heldOut(p, 0.78);
function swaySingPose(p) {
  const P = stance(p, false), s = Math.sin(2 * TAU * p), belt = swayBelt(p);
  setR(P, 'pelvis', 1 * DEG, 0, 4 * DEG * s);
  plant(P, { R: { x: -0.13, z: 0.0, turn: 10 }, L: { x: 0.13, z: 0.02, turn: 12 } }, { weight: 0.5 + 0.26 * s, sink: 0.015, dx: 0.02 * s });
  setR(P, 'spine', 0, 0, -3 * DEG * s); setR(P, 'chest', -3 * DEG * belt, 0, -4 * DEG * s);
  arm(P, 'R', -24, 8, -1.35, -58, -8);
  arm(P, 'L', -86 - 20 * belt, -26, 0.2, -76 + 20 * belt, -10);
  setR(P, 'neck', -4 * DEG * belt, 0, 0); setR(P, 'head', (-14 * belt + 2) * DEG, 6 * DEG * s, 7 * DEG * s);
  return P;
}
// Not moving at all: no sway, no glance, the eyes on one place.
function starePose() { const P = stance(0); setR(P, 'head', 2 * DEG, 0, 0); return P; }
function sitStarePose() { const P = sitting(); armTo(P, 'L', 'lapL'); armTo(P, 'R', 'lapR'); setR(P, 'head', 3 * DEG, 0, 0); return P; }
// A wink: the head on one side and the face screwed up for a beat.
const winkK = (p) => held(p, 0.3, 0.44);
function winkPose(p) {
  const P = stance(p), k = winkK(p);
  setR(P, 'head', -3 * DEG * k, 6 * DEG * k, 12 * DEG * k);
  return P;
}
// In toward the lens from the waist.
function leanInPose(p) {
  const P = stance(p), k = held(p, 0.1, 0.8);
  setR(P, 'spine', 12 * DEG * k, 0, 0); setR(P, 'chest', 18 * DEG * k, 0, 0);
  setR(P, 'neck', -14 * DEG * k, 0, 0); setR(P, 'head', -8 * DEG * k, 0, 0);
  return P;
}
// A trip: the body pitches forward, the arms go everywhere, and they catch themselves.
function stumblePose(p) {
  const P = stance(p, false), k = held(p, 0.05, 0.5), fl = Math.sin(9 * TAU * p) * k;
  setR(P, 'spine', 26 * DEG * k, 0, 0); setR(P, 'chest', 8 * DEG * k, 6 * DEG * fl, 0);
  // the right foot caught and up off the floor, all the weight thrown onto the left and forward over it
  plant(P, { L: IDLE_FEET.L, R: { ...IDLE_FEET.R, heel: 30 * k, lift: 0.07 * k } }, { weight: mixN(0.28, 0.95, smooth(0, 0.5, k)), sink: 0.04 * k, dz: 0.05 * k });
  arm(P, 'R', -2 - 90 * k + 20 * fl, 0, -0.07 - 0.6 * k, -20, -8);
  arm(P, 'L', -2 - 70 * k - 20 * fl, 0, 0.07 + 0.7 * k, -30, -8);
  setR(P, 'head', -10 * DEG * k, 0, 0);
  return P;
}
// Throwing up (plugins/patrons, a drunk): bent double, hands on the knees, and three heaves, each one pulling the
// shoulders in and the head down, then a wipe of the mouth with the back of the right hand.
const retchK = (p) => held(p, 0.05, 0.82);
const retchHeave = (p) => bump(p, 0.3, 0.035) + bump(p, 0.45, 0.035) + 0.8 * bump(p, 0.6, 0.04);
const retchWipe = (p) => held(p, 0.84, 0.96);
function retchPose(p) {
  const P = stance(p, false), k = retchK(p), h = retchHeave(p), w = retchWipe(p);
  plant(P, { L: IDLE_FEET.L, R: IDLE_FEET.R }, { weight: 0.5, sink: 0.09 * k, dz: -0.03 * k });
  setR(P, 'spine', (34 * k + 6 * h) * DEG, 0, 0); setR(P, 'chest', (22 * k + 10 * h) * DEG, 0, 0);
  setR(P, 'neck', (-18 * k + 12 * h) * DEG, 0, 0); setR(P, 'head', (-8 * k + 10 * h) * DEG, 0, 0);
  // hands down onto the knees; the right comes up to the mouth after
  arm(P, 'L', -2 - 40 * k, 8 * k, 0.07 + 0.1 * k, -12 - 30 * k, -8);
  arm(P, 'R', -2 - 40 * k * (1 - w) - 75 * w, -8 * k, -0.07 - 0.1 * k + 0.2 * w, -12 - 30 * k - 90 * w, -8);
  return P;
}
// Drunk on their feet: a slow lean round the hips that over-corrects, the arms a beat late, the head lolling.
function drunkSwayPose(p) {
  const P = stance(p, false), a = Math.sin(TAU * p), b = Math.sin(TAU * (p - 0.12)), c = Math.sin(2 * TAU * p + 1);
  plant(P, { L: IDLE_FEET.L, R: IDLE_FEET.R }, { weight: 0.5 + 0.22 * a, sink: 0.02 });
  setR(P, 'spine', 3 * DEG, 0, 7 * DEG * a); setR(P, 'chest', 2 * DEG, 4 * DEG * c, 5 * DEG * b);
  setR(P, 'neck', 6 * DEG, 0, -6 * DEG * b); setR(P, 'head', (8 + 4 * c) * DEG, 6 * DEG * c, -9 * DEG * b);
  arm(P, 'L', -6 - 8 * b, 0, 0.1 + 0.05 * b, -16, -8); arm(P, 'R', -6 + 8 * b, 0, -0.1 + 0.05 * b, -16, -8);
  return P;
}
// A wind-up and a fling, underarm: into a pan, a sink, a tray.
const tossWind = (p) => smooth(0.12, 0.32, p) * (1 - smooth(0.42, 0.48, p));
const tossFling = (p) => smooth(0.42, 0.5, p) * (1 - smooth(0.7, 0.86, p));
function tossPose(p) {
  const P = stance(p), w = tossWind(p), f = tossFling(p);
  arm(P, 'R', -2 + 20 * w - 85 * f, 0, -0.07 - 0.1 * w, -12 - 80 * w + 6 * f, -8 + 20 * w);
  setR(P, 'chest', 6 * DEG * f, (14 * w - 10 * f) * DEG, 0);
  return P;
}
// ── At a card table (plugins/gametable says it, client/shared/npc-acts.js reads it). ──
// A check: the right hand comes forward onto the felt and knocks twice, knuckles down, the left keeping its cards.
const rapTap = (p) => bump(p, 0.34, 0.035) + bump(p, 0.5, 0.035);
function sitRapPose(p) {
  const P = sitting(14), k = held(p, 0.04, 0.72), up = k * (1 - rapTap(p));
  // a long reach: a card table's chairs stand back from its rail
  arm(P, 'R', -2 - 100 * k, 0, -0.07, -12 - 22 * k - 30 * up, -8 + 26 * k, 0);
  arm(P, 'L', -46, -14, 0.1, -60, -12);
  setR(P, 'spine', (6 + 12 * k) * DEG, 0, 0); setR(P, 'chest', 8 * DEG * k, -8 * DEG * k, 0); setR(P, 'head', 6 * DEG * k, 0, 0);
  return P;
}
// At somebody's door (plugins/roomstage knockPost): the right fist comes up to the leaf at head height and raps three
// times, rap-rap, rap, then drops, and they stand back and wait with the weight on one hip. One loop is one knock;
// roomstage plays it once per knock and stands them at the door between knocks (gametable's KNOCK_EVERY_MS).
const knockRap = (p) => bump(p, 0.1, 0.012) + bump(p, 0.135, 0.012) + bump(p, 0.19, 0.012);
function knockPose(p) {
  const P = stance(p * 2), k = held(p, 0.02, 0.24), r = knockRap(p);
  // the fist forward and up, the forearm flicking in from the elbow on each rap
  arm(P, 'R', -2 - 78 * k, 10 * k, -0.07 - 0.05 * k, -12 - 88 * k + 22 * r, -8 - 12 * k);
  arm(P, 'L', -6, -8, 0.1, -18, -8);
  setR(P, 'chest', 3 * DEG * r, -6 * DEG * k, 0); setR(P, 'head', (-4 * k + 8 * (1 - k) * held(p, 0.4, 0.86)) * DEG, 0, 0);
  return P;
}
// A fold: the cards flicked face down toward the middle with the back of the hand.
function sitMuckPose(p) {
  const P = sitting(10), f = held(p, 0.28, 0.62), w = Math.max(held(p, 0.05, 0.3), f);   // (up until the flick's done: let down first, the elbow snapped past straight)
  arm(P, 'R', -2 - 84 * w - 16 * f, 0, -0.07 - 0.06 * w, -12 - 50 * w + 44 * f, -8 + 24 * f);
  arm(P, 'L', -12, -40, 0.12, -40, -8);
  setR(P, 'chest', (4 + 6 * f) * DEG, 6 * DEG * w, 0); setR(P, 'head', 6 * DEG, -8 * DEG * f, 0);
  return P;
}
// A call or a bet: both hands round a stack, pushed out over the line and let go.
function sitChipsPose(p) {
  const P = sitting(12), k = held(p, 0.08, 0.66), push = smooth(0.25, 0.5, p) * (1 - smooth(0.7, 0.86, p));
  for (const [s, sg] of [['R', 1], ['L', -1]]) arm(P, s, -2 - 88 * k - 12 * push, 0, sg * -0.07 + sg * 0.12 * k, -12 - 36 * k + 30 * push, -8);
  setR(P, 'spine', (6 + 10 * k + 10 * push) * DEG, 0, 0); setR(P, 'head', 6 * DEG * k, 0, 0);
  return P;
}
// Dealing: the deck held in the left hand at the chest, the right pitching a card off the top in a flick each beat,
// the head turning after it round the table.
function dealPose(p) {
  const P = stance(p), c = Math.cos(TAU * p * 3), s = Math.sin(TAU * p * 3);
  arm(P, 'L', -20, -30, 0.05, -96, -10);
  arm(P, 'R', -2 - 58 - 10 * s, 0, -0.07 - 0.12 * (0.5 + 0.5 * c), -12 - 30 + 26 * s, -8 + 20 * s);
  setR(P, 'chest', 8 * DEG, 12 * DEG * Math.sin(TAU * p), 0); setR(P, 'head', 18 * DEG, 22 * DEG * Math.sin(TAU * p), 0);
  return P;
}
// Both hands at the front of the coat, tugging it straight, the chin up.
function adjustPose(p) {
  const P = stance(p), k = held(p, 0.1, 0.78), tug = 6 * k * Math.sin(3 * TAU * p);
  arm(P, 'R', -28 * k - 2, 62 * k, -0.06, -12 - 98 * k + tug, -8);
  arm(P, 'L', -28 * k - 2, -62 * k, 0.06, -12 - 98 * k + tug, -8);
  setR(P, 'head', -8 * DEG * k, 0, 0);
  return P;
}
// The same, in a chair: the arms and head do it and the seat holds the rest.
const sitOf = (fn, lean = 8) => (p) => takeArms(sitting(lean), fn(p));

// Frightened: crouched, the arms up over the head, shaking.
function cowerPose(p) {
  const P = stance(p, false), sh = Math.sin(30 * TAU * p);
  // crouched over the feet where they were, up on the balls, the hips back under the bent back
  plant(P, { L: { ...IDLE_FEET.L, heel: 18 }, R: { ...IDLE_FEET.R, heel: 14 } }, { weight: 0.45, sink: 0.24, dz: -0.07 });
  setR(P, 'spine', 22 * DEG, 0, 0); setR(P, 'chest', 10 * DEG, 2 * DEG * sh, 0);
  arm(P, 'R', -115, 55, 0.35, -125, -10); arm(P, 'L', -115, -55, -0.35, -125, -10);
  setR(P, 'head', 25 * DEG, 0, 0);
  return P;
}
// ── A dancer's clips. Every one lasts a whole number of beats at the club's 124 bpm (gl/room-renderer.js's `beat` lamp
// runs on the same clock), and gl/room-people.js starts each slot on a bar, so the hips land when the red wash
// fires. `beats(p, n)` is where in the beat a clip of n beats is: 0 on the beat, rising to 1 just before the next.
export const DANCE_BEAT = 60 / 124;
const beatOf = (p, n) => { const x = p * n; return x - Math.floor(x); };
// a dip that lands on the beat and lets go before the next, as a knee gives on a downbeat
// It comes in over the last ATTACK of the beat before rather than all at once: a dip that started on the beat in a
// single frame dropped the hips 4 cm and snapped both knees 18 degrees on every downbeat.
const ATTACK = 0.18;
const onBeat = (p, n, w = 4) => { const x = beatOf(p, n), r = clamp01((x - 1 + ATTACK) / ATTACK); return Math.exp(-x * w) + r * r * (3 - 2 * r) * (1 - Math.exp(-w)); };
// Quarter time: a dancer's clip is four times its beats long, every move taking four beats of the club's. (Half time
// was still quick for the room: David, 2026-12-08, slower and sensual. Still whole beats, so she stays on the music)
const DANCE_HALF = 4 * DANCE_BEAT;
// ── Her feet. Every dancer's clip is footwork on two footholds (plant, actor-plant.js): the feet stay where she put
// them and the legs are solved to them, so nothing the hips do slides a foot or lifts one off the floor. Dancing
// in place is the weight going from foot to foot:
//   - the hips go over the foot that has the weight, and the hip on the other side drops, so the loaded leg is
//     long and nearly straight and the free one bends;
//   - the free foot comes up onto its ball with the heel turned out, which brings its knee in across the other;
//     it goes flat again as the weight comes back, heel first down, never sliding;
//   - a knee gives because the hips go down (`sink`), and both bend, because both feet are still on the floor;
//   - the weight moves on the beat and stays a moment, rather than swinging back and forth like a pendulum.
// `w` is the share on the left. o: { x, half the stance's width; z, how far the left foot is ahead of the right;
// heel, how far a free heel comes up; turn, toe out on a loaded foot; turnIn, how far a free one turns in; sink,
// dx, dz; hike, how far the free side's hip drops, degrees; shift }. Set the pelvis's tilt and turn before it.
function footwork(P, w, o = {}) {
  const { x = 0.11, z = 0, heel = 30, turn = 9, turnIn = 8, sink = 0, dx = 0, dz = 0, hike = 7, shift, liftL = 0, liftR = 0 } = o;
  const free = (k) => clamp01((0.5 - k) * 2.4);
  const fL = free(w), fR = free(1 - w);
  // a foothold at the ball: the free foot swivels on it, heel out, as it comes up; `liftL`/`liftR` raise a free one
  // off the floor, toe pointed
  const foot = (sg, f, zz, up) => ({ x: sg * x, z: zz + 0.11, ball: true, heel: heel * Math.pow(f, 0.75) + 90 * up, lift: up, turn: turn - (turn + turnIn) * smooth(0.25, 1, f) });
  setR(P, 'pelvis', 0, 0, hike * (2 * w - 1) * DEG);
  return plant(P, { L: foot(1, fL, z / 2, liftL), R: foot(-1, fR, -z / 2, liftR) }, { weight: w, sink, dx, dz, shift });
}
// A planted leg taken off the floor into the clip's own angles (degrees, [x, y, z] for the thigh, shin and foot) by
// `k`, 0 planted and 1 the clip's, so a kick leaves the floor from where the foot was rather than jumping to it.
// Put the weight on the other foot first: a leg can't come up while it's holding her.
function liftLeg(P, sd, k, thigh, shin, foot) {
  if (!(k > 0)) return P;
  for (const [b, a] of [['thigh', thigh], ['shin', shin], ['foot', foot], ['toe', [0, 0, 0]]]) {
    const i = B[b + sd] * 3;
    for (let c = 0; c < 3; c++) P.r[i + c] += (a[c] * DEG - P.r[i + c]) * k;
  }
  return P;
}
// the weight on the beat: from one foot to the other quickly, then staying there (`n` steps over the clip, the
// first onto the left)
const onFeet = (p, n, hold = 0.7) => { const s = Math.sin(n * Math.PI * p); return 0.5 + 0.5 * Math.sign(s) * Math.pow(Math.abs(s), hold); };

// Dancing on the spot over eight beats: the weight goes from foot to foot on every beat, the free heel up and its
// knee in, a dip on each downbeat, the hips rolling a figure of eight with the chest turning against them and the
// head a little behind the chest. The right hand sweeps up over the head through the first bar, the left through
// the second.
function dancePose(p) {
  const P = stance(p, false), s = Math.sin(4 * TAU * p), c = Math.cos(4 * TAU * p), dip = onBeat(p, 8);
  const upR = Math.sin(Math.PI * Math.min(1, 2 * p)) ** 2, upL = Math.sin(Math.PI * Math.max(0, 2 * p - 1)) ** 2;
  const w = onFeet(p, 8);
  setR(P, 'pelvis', (3 + 4 * dip) * DEG, 9 * DEG * c, 0);
  footwork(P, w, { sink: 0.03 + 0.035 * dip, dx: 0.025 * (2 * w - 1), hike: 9 });
  setR(P, 'spine', (2 * dip + 4 * Math.sin(4 * TAU * p - 0.9)) * DEG, -6 * DEG * c, -5 * DEG * s);
  setR(P, 'chest', 5 * DEG * Math.sin(4 * TAU * p - 1.7), -9 * DEG * c, -5 * DEG * s);
  arm(P, 'R', -32 - 128 * upR + 6 * s, 22, -0.18 - 0.2 * upR, -64 + 44 * upR, -10, 10 * s);
  arm(P, 'L', -32 - 128 * upL - 6 * s, -22, 0.18 + 0.2 * upL, -64 + 44 * upL, -10, -10 * s);
  setR(P, 'neck', -4 * DEG * (upR + upL), 0, 0);
  setR(P, 'head', (4 * dip - 8 * (upR + upL)) * DEG, 9 * DEG * Math.cos(4 * TAU * p - 0.6), 6 * DEG * Math.sin(4 * TAU * p - 0.6));
  return P;
}
// A step-touch: a step out to the left, the right foot brought in to touch beside it, and back the other way, four
// counts of two of the club's beats, twice over the clip. The feet are picked up and put down, never slid; the weight
// follows the step a moment late and the shoulders a moment after the weight, and the arms swing across with them.
const stepOver = (c, at) => { const k = clamp01((c - at) / 0.8); return [smooth(0.14, 0.86, k), k > 0 && k < 1 ? 0.05 * Math.min(1, 2.2 * Math.sin(Math.PI * k)) : 0]; };
function stepTouchPose(p) {
  const P = stance(p, false), c = 4 * beatOf(p, 2), S = 0.16, x = 0.1;
  const [l1, u1] = stepOver(c, 0.05), [r1, v1] = stepOver(c, 1.05), [r2, v2] = stepOver(c, 2.05), [l2, u2] = stepOver(c, 3.05);
  const side = (t) => 2 * (smooth(0.4, 1.15, t) - smooth(2.4, 3.15, t)) - 1;   // -1 over the right foot, 1 over the left
  const w = side(c), late = side((c + 3.75) % 4), dip = onBeat(p, 8, 3);
  const touchR = smooth(1.5, 1.9, c) * (1 - smooth(2.05, 2.4, c)), touchL = smooth(3.5, 3.9, c) + (1 - smooth(0.05, 0.4, c));
  setR(P, 'pelvis', (2 + 3 * dip) * DEG, -7 * DEG * w, 6 * DEG * w);
  plant(P, {
    L: { x: x - S + 2 * S * (l1 - l2), z: 0.03, turn: 9, lift: u1 + u2, heel: 26 * Math.min(1, touchL) },
    R: { x: -x - S + 2 * S * (r1 - r2), z: -0.01, turn: 9, lift: v1 + v2, heel: 26 * touchR },
  }, { weight: 0.5 + 0.44 * w, sink: 0.03 + 0.03 * dip });
  setR(P, 'spine', (2 + 2 * dip) * DEG, 6 * DEG * late, -4 * DEG * late); setR(P, 'chest', 0, 9 * DEG * late, -4 * DEG * late);
  arm(P, 'R', -34 + 16 * late, 26 + 14 * late, -0.26 + 0.12 * late, -78 - 14 * dip, -10, -8 * late);
  arm(P, 'L', -34 - 16 * late, -26 + 14 * late, 0.26 + 0.12 * late, -78 - 14 * dip, -10, -8 * late);
  setR(P, 'neck', 3 * dip * DEG, 0, 0); setR(P, 'head', 2 * dip * DEG, -10 * DEG * late, 5 * DEG * late);
  return P;
}
// Getting the room clapping, eight of the club's beats: the hands together over the head on every other one, the
// weight going across a foot at a time and the chest opening as they come apart.
const clapAt = (p) => { const x = beatOf(p + 0.125, 4) - 0.5; return Math.exp(-(x * x) / 0.018); };
function clapAlongPose(p) {
  const P = stance(p, false), k = clapAt(p), w = onFeet(p, 4, 0.6), s = 2 * w - 1;
  setR(P, 'pelvis', (1 + 2 * k) * DEG, 5 * DEG * s, 0);
  footwork(P, w, { x: 0.12, z: 0.04, heel: 20, sink: 0.02 + 0.025 * k, hike: 7 });
  setR(P, 'spine', (2 * k - 2) * DEG, -3 * DEG * s, -4 * DEG * s); setR(P, 'chest', (4 * k - 5) * DEG, -4 * DEG * s, -3 * DEG * s);
  arm(P, 'R', -138 - 6 * k, 10 + 10 * k, 0.22 - 0.38 * k, -50 - 4 * k, -4);
  arm(P, 'L', -138 - 6 * k, -10 - 10 * k, -0.22 + 0.38 * k, -50 - 4 * k, -4);
  setR(P, 'neck', -3 * DEG, 0, 0); setR(P, 'head', (4 * k - 6) * DEG, 14 * DEG * Math.sin(TAU * p), 4 * DEG * s);
  return P;
}
// A big wave to the back of the room, sixteen beats: one arm up and over from side to side, slowly, the whole body
// leaning after it and the other hand on the hip, then the same with the other arm.
function crowdWavePose(p) {
  const P = stance(p, false), R = held(p, 0.03, 0.5), L = held(p, 0.5, 0.86), s = Math.sin(4 * TAU * p), late = Math.sin(4 * TAU * p - 0.7);
  const w = 0.5 + 0.34 * s;
  setR(P, 'pelvis', 1 * DEG, 5 * DEG * (R - L), 0);
  footwork(P, w, { x: 0.13, z: 0.03, heel: 18, sink: 0.025, hike: 7 });
  setR(P, 'spine', -2 * DEG, 0, -5 * DEG * late); setR(P, 'chest', -4 * DEG, -6 * DEG * (R - L), -5 * DEG * late);
  const up = (sd, k, sg) => { const H = ARM_AT['hip' + sd]; arm(P, sd, mixN(H[0], -150, k), mixN(H[1], sg * 14, k), mixN(H[2], sg * 0.05 - 0.3 * late, k), mixN(H[3], -26 - 10 * Math.abs(s), k), mixN(H[4], -6, k), 16 * late * k); };
  up('R', R, 1); up('L', L, -1);
  setR(P, 'neck', -3 * DEG, 0, 0); setR(P, 'head', -6 * DEG, 16 * DEG * Math.sin(TAU * p), -5 * DEG * late);
  return P;
}
// Watching with the music in them, eight beats: the weight on the left leg, the head going on the beat with the
// shoulders a little after it, the right heel tapping and the hands loose at the belt.
function nodAlongPose(p) {
  const P = stance(p, false), b = onBeat(p, 8, 3), a = onBeat(p + 0.94, 8, 3), s = Math.sin(TAU * p);
  setR(P, 'pelvis', 1 * DEG, -4 * DEG, 3 * DEG);
  plant(P, { L: { x: 0.11, z: 0, turn: 8 }, R: { x: -0.13, z: 0.18, ball: true, turn: 14, heel: 10 * (1 - b) } }, { weight: 0.76 + 0.04 * s, sink: 0.01 + 0.008 * b });
  setR(P, 'spine', 2 * a * DEG, 0, -3 * DEG); setR(P, 'chest', (1 + 3 * a) * DEG, 4 * DEG * s, -1 * DEG);
  onBelly(P, 'R'); arm(P, 'L', -8 - 3 * a, -20, 0.14, -30 - 4 * a, -8);
  setR(P, 'neck', (3 * b - 1) * DEG, 0, 0); setR(P, 'head', (7 * b - 4) * DEG, 9 * DEG * s, 3 * DEG * Math.sin(TAU * p + 1));
  return P;
}
// A body roll over eight beats, one every two: the wave goes up from the knees through the hips, the waist, the
// chest and the neck to the head, each a little after the one below, and the hands run down the front from the
// ribs to the thighs with it. The fourth roll ends with a pop of the hip.
function bodyRollPose(p) {
  const P = stance(p, false), w = (ph) => Math.sin(4 * TAU * p - ph), k = 0.5 - 0.5 * Math.cos(4 * TAU * p), pop = bump(p, 0.88, 0.04);
  const kn = 0.5 + 0.5 * w(0);
  // the knees go forward and down first, then the hips come through over them: the feet flat, a little apart,
  // the left a touch ahead, the weight even until the pop puts it on the left
  setR(P, 'pelvis', 13 * DEG * w(0.6), 0, 0);
  footwork(P, 0.5 + 0.4 * pop, { x: 0.1, z: 0.06, sink: 0.07 * kn, dz: 0.035 * w(0.6) - 0.02, heel: 22, hike: 10 });
  setR(P, 'spine', -9 * DEG * w(1.3), 0, -5 * DEG * pop); setR(P, 'chest', -11 * DEG * w(2.0), 0, -5 * DEG * pop);
  setR(P, 'neck', -6 * DEG * w(2.6), 0, 0); setR(P, 'head', -9 * DEG * w(3.2), 0, 4 * DEG * pop);
  arm(P, 'R', -40 + 32 * k, 40, -0.12, -102 + 52 * k, -14); arm(P, 'L', -40 + 32 * k, -40, 0.12, -102 + 52 * k, -14);
  return P;
}
// A hair whip over eight beats: both hands up behind the head, the chest and head circling once a bar and flung
// back on its third beat, the knees giving into the fling.
function hairWhipPose(p) {
  const P = stance(p, false), s = Math.sin(2 * TAU * p), c = Math.cos(2 * TAU * p), fling = bump(p, 0.31, 0.035) + bump(p, 0.81, 0.035);
  // feet wide and flat to throw from, the knees giving into each fling and the weight going round with the head
  setR(P, 'pelvis', 4 * fling * DEG, 7 * DEG * s, 0);
  footwork(P, 0.5 + 0.18 * c, { x: 0.14, turn: 12, sink: 0.02 + 0.06 * fling, dz: -0.02 * fling, hike: 5 });
  arm(P, 'R', -150, 30, -0.35, -110, -10); arm(P, 'L', -150, -30, 0.35, -110, -10);
  setR(P, 'spine', (6 * c - 7 * fling) * DEG, 0, 6 * DEG * s);
  setR(P, 'chest', (8 * c - 9 * fling) * DEG, 0, 8 * DEG * s);
  setR(P, 'neck', (10 * c - 16 * fling) * DEG, 0, 8 * DEG * s);
  setR(P, 'head', (12 * c - 22 * fling) * DEG, 0, 10 * DEG * s);
  return P;
}
// Hip circles over eight beats, one a bar: the hips going round over soft knees, the left hand on the hip and the
// right drawn slowly up the thigh and the side to the hair, and down again.
function hipCirclePose(p) {
  const P = stance(p, false), s = Math.sin(2 * TAU * p), c = Math.cos(2 * TAU * p), up = 0.5 - 0.5 * Math.cos(TAU * p);
  // the hips go round over feet that don't move: out over the left foot, forward, over the right, back, the
  // weight following them and the heel of whichever foot they've left coming up a little
  setR(P, 'pelvis', 9 * DEG * c, 0, 0);
  footwork(P, 0.5 + 0.38 * s, { x: 0.12, sink: 0.045, dx: 0.02 * s, dz: 0.045 * c, heel: 16, hike: 12 });
  setR(P, 'spine', -4 * DEG * c, 0, -8 * DEG * s); setR(P, 'chest', -4 * DEG * c, 0, -5 * DEG * s);
  // the left hand on the hip (ARM_AT hipL; gl/figure-reach.js puts the palm on her)
  zeroR(P, 'uarmL'); zeroR(P, 'farmL'); zeroR(P, 'handL'); armTo(P, 'L', 'hipL');
  arm(P, 'R', -10 - 150 * up, 30 * up, -0.14 - 0.24 * up, -20 - 90 * up, -10);
  setR(P, 'head', (-6 * up + 3 * c) * DEG, 0, 6 * DEG * s);
  return P;
}
// Dropping low over eight beats: down into a deep squat with the knees wide through the first bar, the hands on
// the knees and the back flat, a beat held there, and up again through the second with a roll up the spine.
function dropLowPose(p) {
  const P = stance(p, false), down = smooth(0, 0.42, p) * (1 - smooth(0.56, 0.96, p)), roll = bump(p, 0.74, 0.08);
  // a wide stance, toes out, so the knees open over the feet; the hips go down and back to keep her over them,
  // and the heels come up at the bottom, as they do in heels
  setR(P, 'pelvis', -10 * roll * DEG, 0, 0);
  plant(P, { L: { x: 0.2, z: 0.12, ball: true, turn: 30, heel: 24 * down * down }, R: { x: -0.2, z: 0.12, ball: true, turn: 30, heel: 24 * down * down } },
    { sink: 0.44 * down, dz: -0.1 * down });
  setR(P, 'spine', (26 * down - 10 * roll) * DEG, 0, 0); setR(P, 'chest', (6 * down - 12 * roll) * DEG, 0, 0);
  arm(P, 'R', -18 - 34 * down, 24, -0.12 - 0.3 * down, -18 - 20 * down, -10); arm(P, 'L', -18 - 34 * down, -24, 0.12 + 0.3 * down, -18 - 20 * down, -10);
  setR(P, 'neck', -10 * down * DEG, 0, 0); setR(P, 'head', (-16 * down - 8 * roll) * DEG, 0, 0);
  return P;
}
// An arch over eight beats: the right hand up behind the head and the left on the hip, the back arched and let go
// once a bar, the hip popped out on the second and fourth beats.
function backArchPose(p) {
  const P = stance(p, false), arch = Math.sin(Math.PI * beatOf(p, 2)) ** 2, pop = bump(p, 0.125, 0.035) + bump(p, 0.375, 0.035) + bump(p, 0.625, 0.035) + bump(p, 0.875, 0.035);
  // all the weight on the left, its leg long; the right up on its ball with the knee in, and the hip popped out
  // over the left foot on the second and fourth beats
  setR(P, 'pelvis', -6 * arch * DEG, 6 * DEG * pop, 6 * DEG * pop);
  footwork(P, 0.86 + 0.1 * pop, { x: 0.1, z: -0.04, dx: 0.035 * pop, sink: 0.015 + 0.02 * arch, heel: 34, hike: 9 });
  setR(P, 'spine', -12 * arch * DEG, 0, -5 * DEG * pop); setR(P, 'chest', -14 * arch * DEG, 0, -4 * DEG * pop);
  arm(P, 'R', -150, 30, -0.35, -110, -10);
  zeroR(P, 'uarmL'); zeroR(P, 'farmL'); zeroR(P, 'handL'); armTo(P, 'L', 'hipL');
  setR(P, 'neck', -10 * arch * DEG, 0, 0); setR(P, 'head', -14 * arch * DEG, 10 * DEG, 4 * DEG * pop);
  return P;
}
// A look back over eight beats: turned half away with the hips, the chest further, looking back over the right
// shoulder, the right hand flat on the hip behind, the hips swaying on every beat.
function lookBackPose(p) {
  const P = stance(p, false), s = Math.sin(4 * TAU * p), turn = smooth(0, 0.12, p) * (1 - smooth(0.88, 1, p)), dip = onBeat(p, 8);
  // the hips turned away over feet that stay facing the room (the thighs turn in their sockets), the weight
  // from foot to foot on every beat
  setR(P, 'pelvis', 3 * dip * DEG, -28 * turn * DEG, 0);
  const w = onFeet(p, 8);
  footwork(P, w, { x: 0.1, z: 0.05, sink: 0.02 + 0.025 * dip, dx: 0.02 * (2 * w - 1), heel: 26, hike: 9 });
  setR(P, 'spine', -4 * DEG, -10 * turn * DEG, -4 * DEG * s); setR(P, 'chest', -4 * DEG, -14 * turn * DEG, -4 * DEG * s);
  // the right hand flat on the hip behind (ARM_AT behindR), the left loose at the waist
  zeroR(P, 'uarmR'); zeroR(P, 'farmR'); zeroR(P, 'handR'); armTo(P, 'R', 'behindR'); arm(P, 'L', -14, -34, 0.3, -70, -10);
  setR(P, 'neck', 0, -14 * turn * DEG, 0); setR(P, 'head', -4 * DEG, -30 * turn * DEG, 5 * DEG * s);
  return P;
}
// A shimmy over four beats: leaning in a touch with the arms open low, the shoulders going back and forth twice a
// beat while the hips and head hold still.
function shimmyPose(p) {
  const P = stance(p, false), sh = Math.sin(8 * TAU * p), dip = onBeat(p, 4);
  // feet flat and a little wide, knees soft, the hips back to balance the lean
  footwork(P, 0.5, { x: 0.13, sink: 0.035 + 0.02 * dip, dz: -0.03 });
  setR(P, 'spine', 10 * DEG, 0, 0); setR(P, 'chest', 2 * DEG, 13 * DEG * sh, 0);
  arm(P, 'R', -36, 10, -0.62, -30, -10); arm(P, 'L', -36, -10, 0.62, -30, -10);
  setR(P, 'neck', -6 * DEG, -10 * DEG * sh, 0); setR(P, 'head', -6 * DEG, -3 * DEG * sh, 0);
  return P;
}
// Jumping on the spot over eight beats, four hops: down into the knees, up off the floor with the arms thrown up,
// and down again into the knees to soak it. The bust and the hair follow on their springs (gl/room-people.js).
// (the hop's height, 0 to 1: the renderer stands a body's lowest sole on the floor, so the clip's face hands it
// `air` in metres to leave her up there; gl/room-people.js)
const jumpAir = (p) => { const q = beatOf(p, 4); return q > 0.3 && q < 0.78 ? Math.sin(Math.PI * (q - 0.3) / 0.48) : 0; };
function jumpPose(p) {
  const P = stance(p, false), q = beatOf(p, 4);
  // the crouch before each hop and the landing after it, and the hop itself, half a beat in the air
  const air = jumpAir(p), crouch = bump(q, 0.16, 0.07) + 0.8 * bump(q, 0.9, 0.06);
  footwork(P, 0.5, { x: 0.11, sink: 0.02 + 0.13 * crouch, heel: 10 + 30 * air });
  setR(P, 'spine', (10 * crouch - 4 * air) * DEG, 0, 0); setR(P, 'chest', (4 * crouch - 6 * air) * DEG, 0, 0);
  const up = Math.min(1, air * 1.4);
  arm(P, 'R', -30 - 120 * up + 20 * crouch, 24, -0.2 - 0.3 * up, -60 + 40 * up, -10); arm(P, 'L', -30 - 120 * up + 20 * crouch, -24, 0.2 + 0.3 * up, -60 + 40 * up, -10);
  setR(P, 'head', (8 * crouch - 10 * air) * DEG, 0, 0);
  return P;
}
// A wiggle over four beats: bent forward a little over wide soft knees with the hands on them, the hips shaken
// side to side twice a beat and tipped back on the downbeat, the head turned back over the shoulder.
function wigglePose(p) {
  const P = stance(p, false), sh = Math.sin(8 * TAU * p), dip = onBeat(p, 4);
  setR(P, 'pelvis', (-14 - 6 * dip) * DEG, 6 * DEG * sh, 12 * DEG * sh);
  footwork(P, 0.5 + 0.08 * sh, { x: 0.17, z: 0.04, turn: 18, sink: 0.13 + 0.02 * dip, dz: -0.06, dx: 0.012 * sh, heel: 20 });
  setR(P, 'spine', 24 * DEG, -4 * DEG * sh, -4 * DEG * sh); setR(P, 'chest', 8 * DEG, 0, 0);
  arm(P, 'R', -38, 24, -0.25, -24, -10); arm(P, 'L', -38, -24, 0.25, -24, -10);
  setR(P, 'neck', -14 * DEG, 0, 0); setR(P, 'head', -10 * DEG, 24 * DEG, 0);
  return P;
}
// Squeezing the bust together over eight beats: the upper arms brought in against her sides and the forearms across
// low in front, pressing in on every other beat and easing off between, the shoulders rolled forward with it and
// the hips swaying. The press itself is the shader's (squeezeK, gl/figure-hd.js uSqueeze), off this clip's face.
const squeezeK = (p) => smooth(0, 0.08, p) * (1 - smooth(0.92, 1, p)) * (0.55 + 0.45 * Math.sin(Math.PI * beatOf(p, 4)) ** 2);
function squeezePose(p) {
  const P = stance(p, false), k = squeezeK(p), s = Math.sin(4 * TAU * p), w = onFeet(p, 8);
  setR(P, 'pelvis', 3 * DEG, 7 * DEG * s, 0);
  footwork(P, w, { sink: 0.03, dx: 0.02 * (2 * w - 1), hike: 8 });
  setR(P, 'spine', 4 * DEG, -3 * DEG * s, 0); setR(P, 'chest', (6 + 6 * k) * DEG, 0, 0);
  arm(P, 'R', -20 - 10 * k, 30, 0.12 + 0.16 * k, -78 - 10 * k, -12); arm(P, 'L', -20 - 10 * k, -30, -0.12 - 0.16 * k, -78 - 10 * k, -12);
  setR(P, 'neck', 6 * DEG, 0, 0); setR(P, 'head', 4 * DEG, 8 * DEG * s, 0);
  return P;
}
// Kneeling on the stage over sixteen beats: up on both knees, the body rolling up from the hips once every two
// beats, the arms going up overhead through the first two bars and back down the body through the last two, and an
// arch back on the last beat of each bar.
function kneelRollPose(p) {
  const P = stance(p, false), w = (ph) => Math.sin(8 * TAU * p - ph), up = Math.sin(Math.PI * p) ** 2, arch = bump(p, 0.22, 0.03) + bump(p, 0.47, 0.03) + bump(p, 0.72, 0.03) + bump(p, 0.97, 0.03);
  zeroR(P, 'pelvis'); setR(P, 'pelvis', 10 * DEG * w(0), 0, 4 * DEG * Math.sin(4 * TAU * p));
  // On her knees, which are on the floor and stay there, the toes tucked under and the shins along the floor
  // behind. The roll and the arch move the hips forward of the knees and back, so the thighs lean, not the knees.
  const lean = (-3 + 7 * arch + 5 * w(0)) * DEG;
  kneel(P, lean, 0.12, 0.04);
  setR(P, 'spine', (-8 * w(0.8) - 8 * arch) * DEG, 0, 0); setR(P, 'chest', (-9 * w(1.6) - 10 * arch) * DEG, 0, 0);
  arm(P, 'R', -30 - 130 * up, 26, -0.16 - 0.2 * up, -80 + 60 * up, -10); arm(P, 'L', -30 - 130 * up, -26, 0.16 + 0.2 * up, -80 + 60 * up, -10);
  setR(P, 'neck', -6 * DEG * w(2.2), 0, 0); setR(P, 'head', (-8 * w(2.8) - 14 * arch) * DEG, 0, 0);
  return P;
}
// Kneeling (plant): both knees on the floor `x` either side and `z` ahead of the figure's spot, the shins back
// along the floor and the toes tucked under, the hips over the knees with the thighs leaning `lean` (radians,
// positive is the hips forward). The knee's joint is a few centimetres up, where the kneecap's front puts it.
const KNEE_UP = 0.06, TUCK = 80;
function kneel(P, lean, x = 0.12, z = 0) {
  const A = Math.hypot(...BONES[B.shinL][2]), Bn = Math.hypot(...BONES[B.footL][2]);
  const [ay, dz] = ankleAt(TUCK), back = Math.sqrt(Math.max(0, Bn * Bn - (ay - KNEE_UP) ** 2));
  const foot = (sg) => ({ x: sg * x, z: z - back - dz, turn: 0, heel: TUCK });
  return plant(P, { L: foot(1), R: foot(-1) }, { shift: 0, dz: z + A * Math.sin(lean), y: KNEE_UP + A * Math.cos(lean) - REST[B.thighL][1] });
}
// Taking a tip, played once: down to a crouch at the rail with the right hand out for the note, the note tucked in
// at the hip, up again, and a kiss blown to whoever gave it.
function tipTakePose(p) {
  const P = stance(p, false), low = smooth(0.04, 0.24, p) * (1 - smooth(0.52, 0.7, p)), take = smooth(0.12, 0.26, p), tuck = smooth(0.32, 0.46, p);
  const kiss = smooth(0.66, 0.76, p), blow = smooth(0.8, 0.88, p), done = smooth(0.9, 1, p);
  // down into a crouch on the balls of her feet, knees open over toes turned out, the hips back over the heels;
  // stood, the hips sway from foot to foot
  const sw = Math.sin(2 * TAU * p) * (1 - low);
  setR(P, 'pelvis', 0, 0, 8 * DEG * sw);
  plant(P, { L: { x: 0.15, z: 0.12, ball: true, turn: 24, heel: 30 * low }, R: { x: -0.15, z: 0.12, ball: true, turn: 24, heel: 30 * low } },
    { weight: 0.5 + 0.3 * sw - 0.08 * low, sink: 0.38 * low, dz: -0.07 * low });
  setR(P, 'spine', 22 * low * DEG, 0, 0); setR(P, 'chest', 6 * low * DEG, 0, 0);
  let f = mixN(-10, -62, take), tw = 0, ab = mixN(-0.1, -0.12, take), el = mixN(-14, -12, take);
  f = mixN(f, -8, tuck); tw = mixN(tw, 40, tuck); ab = mixN(ab, -0.28, tuck); el = mixN(el, -50, tuck);   // at the hip
  f = mixN(f, -64, kiss); tw = mixN(tw, 64, kiss); ab = mixN(ab, -0.14, kiss); el = mixN(el, -128, kiss);   // to the mouth
  f = mixN(f, -84, blow); tw = mixN(tw, 20, blow); el = mixN(el, -20, blow);                              // and out
  f = mixN(f, -12, done); tw = mixN(tw, 0, done); ab = mixN(ab, -0.1, done); el = mixN(el, -16, done);
  arm(P, 'R', f, tw, ab, el, -8);
  arm(P, 'L', mixN(-14, -40, low), -34, mixN(0.34, 0.3, low), mixN(-84, -30, low), -10);
  setR(P, 'head', (-10 * low - 4 * kiss * (1 - blow)) * DEG, 0, 6 * DEG * kiss * (1 - done));
  return P;
}
const kissK = (p) => smooth(0.7, 0.76, p) * (1 - smooth(0.86, 0.92, p));
// Picking thrown notes up off the stage, played once, with her back to whoever threw them (plugins/roomstage turns
// her away): a fold at the hips with the legs straight, as in toeTouchPose, the right hand gathering three notes off
// the floor while the hips sway, a look back between her knees, then rolled up slow, the back last, a hand to the
// hip and a look over the shoulder.
function tipPickUpPose(p) {
  const P = stance(0, false), fold = smooth(0.08, 0.3, p) * (1 - smooth(0.66, 0.9, p)), curl = smooth(0.08, 0.3, p) * (1 - smooth(0.76, 0.92, p));
  const hold = smooth(0.3, 0.36, p) * (1 - smooth(0.66, 0.72, p)), sway = Math.sin(2 * TAU * (p - 0.3)) * hold;
  const pick = bump(p, 0.38, 0.04) + bump(p, 0.48, 0.04) + bump(p, 0.58, 0.04), end = smooth(0.86, 0.96, p);
  // the fold is at the hip and the thighs turn back by as much, so the legs stay plumb; the hips sway as she holds it
  // the thighs turn back by as much, so the legs stay plumb, and the root moves by however far the hip joints swing
  // round the pelvis, so the feet stay put (as toeTouchPose holds it, but on the move)
  const th = 80 * fold * DEG, hy = REST[B.thighL][1] - REST[B.pelvis][1], hz = REST[B.thighL][2] - REST[B.pelvis][2];
  // straight legs from the hips, so the turn back at the thigh is exactly the hips' turn and the soles stay flat
  for (const b of ['pelvis', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR']) zeroR(P, b);
  setR(P, 'pelvis', th, 0, 0);
  setR(P, 'thighL', -th, 0, 0); setR(P, 'thighR', -th, 0, 0);
  P.root[1] -= hy * Math.cos(th) - hz * Math.sin(th) - hy; P.root[2] -= hy * Math.sin(th) + hz * Math.cos(th) - hz;
  // rolling up the back comes last, so it stays rounded over a moment after the hips have come up
  setR(P, 'spine', (14 * curl + 6 * fold) * DEG, 0, -9 * sway * DEG); setR(P, 'chest', 10 * curl * DEG, 0, 0);
  // the right hand down to the floor, the fingers closing on each note; the left on the shin to steady her
  arm(P, 'R', mixN(-2, -86, fold), 0, -0.1, -6 - 34 * pick, -4 - 30 * pick);
  arm(P, 'L', mixN(-2, -70, fold), -10 * fold, 0.12, -18 * fold, -6);
  if (end > 0) { const R = ARM_AT.hipL; arm(P, 'L', mixN(-2, R[0], end), mixN(0, R[1], end), mixN(0.07, R[2], end), mixN(-12, R[3], end), R[4]); arm(P, 'R', -10, 8, -0.1, -40 * end - 10, -8); }
  // looking back between her knees while she's over, and over her shoulder once she's up
  setR(P, 'neck', 16 * hold * DEG, 0, 0); setR(P, 'head', (34 * hold - 6 * end) * DEG, -34 * end * DEG, 4 * end * DEG);
  return P;
}
// Taking a note in her cleavage, played once: down at the rail leaning in, her arms pressing her breasts together,
// a shimmy while it's tucked in, the right hand pressing it in at the breastbone, a kiss blown and up.
function tipChestPose(p) {
  const P = stance(p, false), low = smooth(0.04, 0.22, p) * (1 - smooth(0.78, 0.94, p)), squeeze = smooth(0.12, 0.26, p) * (1 - smooth(0.62, 0.72, p));
  const press = smooth(0.56, 0.64, p) * (1 - smooth(0.7, 0.76, p)), kiss = smooth(0.72, 0.8, p) * (1 - smooth(0.86, 0.94, p));
  const shim = Math.sin(6 * TAU * p) * smooth(0.28, 0.34, p) * (1 - smooth(0.5, 0.56, p));
  // down on the balls of her feet with the knees open, as tipTakePose, and leant in over the rail
  plant(P, { L: { x: 0.16, z: 0.12, ball: true, turn: 26, heel: 30 * low }, R: { x: -0.16, z: 0.12, ball: true, turn: 26, heel: 30 * low } },
    { weight: 0.5, sink: 0.36 * low, dz: -0.05 * low });
  setR(P, 'spine', 26 * low * DEG, 0, 0); setR(P, 'chest', (12 * low - 4 * squeeze) * DEG, 0, 7 * shim * DEG);
  // the forearms in under the bust, the elbows squeezed in: from hanging to cupped (ARM_AT cupL/cupR) and tighter
  const cup = (side) => { const C = ARM_AT['cup' + side], sg = side === 'R' ? 1 : -1; return [C[0] - 6 * squeeze, C[1], C[2] - sg * 0.18 * squeeze, C[3] - 8 * squeeze, C[4], C[5]]; };
  const hang = { R: ARM_AT.hangR, L: ARM_AT.hangL };
  for (const side of ['L', 'R']) {
    const a = hang[side], b = cup(side), v = a.map((x, i) => mixN(x, b[i], squeeze));
    arm(P, side, v[0], v[1], v[2], v[3], v[4], v[5]);
  }
  // the right hand pressing it in at the breastbone, then to the mouth and out
  // (eased onto and off the cupped arm, or it jumped there in a frame)
  const onR = smooth(0.52, 0.6, p) * (1 - smooth(0.9, 0.99, p));
  if (onR > 0) {
    const c = ARM_AT.collarR, m = ARM_AT.mouthR, r = hang.R.map((x, i) => mixN(x, cup('R')[i], squeeze)), v = c.map((x, i) => mixN(r[i], mixN(x, m[i], kiss), onR));
    const out = smooth(0.84, 0.9, p) * (1 - smooth(0.9, 0.96, p));
    arm(P, 'R', v[0] - 18 * out, v[1] - 40 * out, v[2], v[3] + 90 * out, v[4], v[5]);
  }
  setR(P, 'neck', 6 * low * DEG, 0, 0); setR(P, 'head', (-14 * low - 4 * kiss) * DEG, 0, 6 * DEG * kiss);
  return P;
}
const chestKissK = (p) => smooth(0.74, 0.8, p) * (1 - smooth(0.84, 0.9, p));
// Holding a tip out to a dancer, played once: the right hand up and out with the note in it, a lean in after it,
// and back.
function tipOfferPose(p) {
  const P = stance(p), k = held(p, 0.08, 0.66);
  arm(P, 'R', -6 - 82 * k, 6, -0.08 - 0.06 * k, -14 + 4 * k, -4);
  setR(P, 'chest', 10 * DEG * k, -8 * DEG * k, 0); setR(P, 'head', -8 * DEG * k, 0, 0);
  return P;
}
// Cheering a dancer on over four beats: the right fist pumped up on the first and third, the left down with a
// drink, the head going with it.
function fistPumpPose(p) {
  const P = stance(p), pump = bump(p, 0.02, 0.06) + bump(p, 0.52, 0.06);
  arm(P, 'R', -70 - 70 * pump, 24, -0.2, -100 + 60 * pump, -10);
  arm(P, 'L', -24, -50, 0.16, -76, -10);
  setR(P, 'chest', -4 * pump * DEG, 0, 0); setR(P, 'head', -10 * pump * DEG, 0, 0);
  return P;
}
// A note held up and waved for the dancer to see, over four beats: the right arm up, the hand going on each beat.
function billWavePose(p) {
  const P = stance(p), wv = Math.sin(4 * TAU * p);
  arm(P, 'R', -132, 16, -0.26, -34, -10, 14 * wv);
  setR(P, 'chest', -3 * DEG, -6 * DEG, 0); setR(P, 'head', -8 * DEG, 0, 0);
  return P;
}
const mixN = (a, b, k) => a + (b - a) * k;
// Getting changed, played once, the way anybody does it: the fingers down the front of the top, a shrug that
// takes it off the shoulders, each arm drawn out behind, a fold of it and a stoop to put it on the side; then
// thumbs in the waistband, a bend with the knees to push the bottoms down, a foot stepped out of each, and up.
// Every move overlaps the next and the weight goes from foot to foot under it, so nothing starts from still.
function undressPose(p) {
  const P = stance(p, false);
  const btn = held(p, 0.02, 0.17), shrug = held(p, 0.17, 0.27), outR = held(p, 0.24, 0.31), outL = held(p, 0.29, 0.36);
  const fold = held(p, 0.36, 0.44), down = held(p, 0.5, 0.76), stepL = held(p, 0.66, 0.72), stepR = held(p, 0.73, 0.8);
  const bend = Math.max(fold * 0.55, down), walk = Math.sin(TAU * 0.5 * p * 4);
  // the fingers working down a button at a time: a small dip of the hands on each
  const pick = Math.sin(TAU * 7 * p) * btn;
  for (const [sd, s] of [['R', 1], ['L', -1]]) {
    let f = -10, tw = 0, ab = -s * 0.1, el = -12;
    f = mixN(f, -42 + 18 * smooth(0.02, 0.17, p) + 3 * pick, btn); tw = mixN(tw, s * 52, btn); el = mixN(el, -118 + 26 * smooth(0.02, 0.17, p), btn);
    // the shrug: the hands go back and down, the elbows behind
    f = mixN(f, 22, shrug); tw = mixN(tw, s * 10, shrug); ab = mixN(ab, -s * 0.28, shrug); el = mixN(el, -30, shrug);
    // each arm drawn out of its sleeve, behind and down, the other hand pulling the cuff
    const out = sd === 'R' ? outR : outL, pull = sd === 'R' ? outL : outR;
    f = mixN(f, 34, out); el = mixN(el, -6, out); ab = mixN(ab, -s * 0.2, out);
    f = mixN(f, -30, pull); tw = mixN(tw, s * 60, pull); el = mixN(el, -70, pull);
    // a fold in front of the belly, then laid down on the side as she stoops
    f = mixN(f, -48, fold); tw = mixN(tw, s * 44, fold); ab = mixN(ab, s * 0.05, fold); el = mixN(el, -84, fold);
    // thumbs in the waistband, pushing down the thighs as the body folds over
    f = mixN(f, mixN(-8, -34, smooth(0.5, 0.7, p)), down); tw = mixN(tw, s * 20, down); ab = mixN(ab, -s * 0.16, down); el = mixN(el, -16, down);
    arm(P, sd, f, tw, ab, el, -10);
  }
  // down for the bottoms with the knees and the back both bending, a foot lifted out of them one at a time
  footwork(P, 0.5 + 0.18 * walk * (1 - down) - 0.32 * stepL + 0.32 * stepR, { x: 0.11, sink: 0.12 * down + 0.03 * fold, dz: -0.05 * down, heel: 6, liftL: 0.09 * stepL, liftR: 0.09 * stepR });
  setR(P, 'spine', (6 * btn + 26 * bend - 4 * shrug) * DEG, 0, 0);
  setR(P, 'chest', (6 * btn - 8 * shrug + 8 * bend) * DEG, (6 * outR - 6 * outL) * DEG, 0);
  setR(P, 'pelvis', 0, 4 * DEG * walk * (1 - down), 0);
  setR(P, 'head', (22 * btn + 16 * fold + 18 * down - 6 * shrug) * DEG, (8 * outR - 8 * outL) * DEG, 0);
  return P;
}
// Taking a layer off on stage, played once and slower than anybody changing: the hips never stop, both hands slide
// from the hips up the sides to the hem, the garment rises over the head with the arms crossed and the back arching,
// it's held out at arm's length a beat and dropped, and the hands come down the body to the hips.
function stripPose(p) {
  const P = stance(p, false), roll = Math.sin(2 * TAU * p), a = smooth(0.02, 0.3, p), b = smooth(0.3, 0.56, p), c = smooth(0.58, 0.74, p), d = smooth(0.76, 0.98, p);
  for (const [sd, s] of [['R', 1], ['L', -1]]) {
    let f = mixN(-8, -30, a), tw = mixN(s * 20, s * 40, a), ab = mixN(-s * 0.18, -s * 0.06, a), el = mixN(-20, -60, a);
    f = mixN(f, -170, b); tw = mixN(tw, s * 6, b); ab = mixN(ab, s * 0.06, b); el = mixN(el, -40, b);
    if (sd === 'R') { f = mixN(f, -84, c); tw = mixN(tw, -10, c); ab = mixN(ab, -0.9, c); el = mixN(el, -4, c); }
    else { f = mixN(f, -60, c); ab = mixN(ab, 0.3, c); el = mixN(el, -90, c); }
    f = mixN(f, -14, d); tw = mixN(tw, s * 34, d); ab = mixN(ab, -s * 0.26, d); el = mixN(el, -76, d);
    arm(P, sd, f, tw, ab, el, -10);
  }
  setR(P, 'spine', (6 * a * (1 - b) - 10 * b * (1 - d)) * DEG, 0, 4 * DEG * roll);
  setR(P, 'chest', -8 * DEG * b * (1 - d), (-10 * c * (1 - d) + 5 * Math.sin(2 * TAU * p - 0.7)) * DEG, -3 * DEG * roll);
  setR(P, 'head', (8 * a * (1 - b) - 16 * b * (1 - c)) * DEG, (-16 * c * (1 - d) + 8 * Math.sin(2 * TAU * p - 1.3)) * DEG, 0);
  setR(P, 'pelvis', 3 * DEG * Math.cos(2 * TAU * p), 12 * DEG * roll, 4 * DEG * Math.cos(2 * TAU * p));
  footwork(P, 0.5 + 0.32 * roll, { heel: 18, hike: 8, sink: 0.015 });
  return P;
}
// Putting a layer back on, played once: a dip to pick it up, then pulling it up the body and over the shoulders,
// and a smooth of it down at the hips.
function redressPose(p) {
  const P = stance(p, false), dip = held(p, 0.04, 0.3), up = smooth(0.38, 0.7, p), sm = held(p, 0.74, 0.86);
  // down for it over her feet, the knees bending because the hips go down and back, then up
  footwork(P, 0.5, { x: 0.12, sink: 0.17 * dip, dz: -0.06 * dip, heel: 10 });
  setR(P, 'spine', 30 * DEG * dip, 0, 0); setR(P, 'chest', (10 * dip - 4 * up) * DEG, 0, 0);
  setR(P, 'head', (14 * dip - 6 * up) * DEG, 0, 0);
  for (const [sd, s] of [['R', 1], ['L', -1]]) {
    const f = mixN(mixN(-6, -40, dip), -60, up), el = mixN(mixN(-10, -20, dip), -130, up), tw = mixN(0, s * 50, up);
    arm(P, sd, mixN(f, -14, sm), mixN(tw, s * 34, sm), -s * mixN(0.12, 0.2, up), mixN(el, -70, sm), -10);
  }
  setR(P, 'uarmR', 0, 0, -0.1 * held(p, 0.5, 0.66)); setR(P, 'uarmL', 0, 0, 0.1 * held(p, 0.5, 0.66));   // a shrug into it
  return P;
}
// ── Taking one garment off, by what it is (client/shared/undress.js picks the clip off the garment's name and says
// where in it the garment leaves the body; the Room Stage draws it on until then). Each is keyed in beats: an arm's
// keys are [from, to, forward, twist, out, elbow], eased in over from..to, the twist and the out mirrored for the
// left; a body's are [from, to, value]. The last key of each brings it back to standing.
const ARM_REST = [-10, 0, -0.1, -12];
function armKeys(P, sd, p, keys, wr = -10) {
  const s = sd === 'R' ? 1 : -1;
  let [f, tw, ab, el] = ARM_REST;
  // (in the order they start, whichever way round a clip lists them: one listed late was skipped until its turn came
  // and then jumped in whole)
  for (const [a, b, kf, kt, ka, ke] of [...keys].sort((x, y) => x[0] - y[0])) {
    const k = smooth(a, b, p);
    if (!k) break;
    f = mixN(f, kf, k); tw = mixN(tw, s * kt, k); ab = mixN(ab, s * ka, k); el = mixN(el, ke, k);
  }
  arm(P, sd, f, tw, ab, el, wr);
}
function keyed(p, keys, v = 0) {
  for (const [a, b, x] of keys) { const k = smooth(a, b, p); if (!k) break; v = mixN(v, x, k); }
  return v;
}
// back to standing from wherever a key left it
const REST_KEY = (a, b) => [a, b, ...ARM_REST];
// the trunk and head, in degrees, from keyed lists
function trunk(P, p, { spine = [], chest = [], head = [], twist = [], tilt = [], hips = [] }) {
  setR(P, 'spine', keyed(p, spine) * DEG, keyed(p, twist) * 0.5 * DEG, keyed(p, tilt) * DEG);
  setR(P, 'chest', keyed(p, chest) * DEG, keyed(p, twist) * 0.5 * DEG, 0);
  setR(P, 'head', keyed(p, head) * DEG, -keyed(p, twist) * 0.6 * DEG, 0);
  if (hips.length) setR(P, 'pelvis', 0, keyed(p, hips) * DEG, 0);
}

// A coat or a jacket: both hands up to the lapels, the fronts opened and pushed back off the shoulders with the chest
// thrown out, one arm drawn out of its sleeve behind and then the other, the coat caught in the right hand as it
// falls, swung round and laid over to the side.
function unCoatPose(p) {
  const P = stance(p, false);
  armKeys(P, 'R', p, [[0.03, 0.16, -44, 46, -0.05, -118], [0.18, 0.3, 18, 10, -0.34, -40], [0.3, 0.4, 36, 0, -0.22, -6],
    [0.4, 0.48, -34, 60, 0.05, -74], [0.5, 0.64, -46, 26, -0.2, -40], [0.64, 0.78, -40, -8, -0.78, -14], REST_KEY(0.82, 0.96)]);
  armKeys(P, 'L', p, [[0.03, 0.16, -44, 46, -0.05, -118], [0.18, 0.3, 18, 10, -0.34, -40], [0.3, 0.38, -26, 58, 0.04, -70],
    [0.38, 0.47, 38, 0, -0.2, -4], [0.5, 0.6, -12, 20, -0.12, -20], REST_KEY(0.66, 0.84)]);
  trunk(P, p, { spine: [[0.03, 0.16, 4], [0.18, 0.3, -6], [0.46, 0.6, 8], [0.62, 0.76, 22], [0.8, 0.95, 0]],
    chest: [[0.18, 0.3, -12], [0.42, 0.5, 2], [0.62, 0.76, 6], [0.8, 0.95, 0]],
    head: [[0.03, 0.16, 18], [0.18, 0.3, -6], [0.3, 0.4, 10], [0.62, 0.76, 20], [0.82, 0.96, 0]],
    twist: [[0.3, 0.38, 8], [0.38, 0.46, -8], [0.5, 0.62, 0], [0.62, 0.76, -26], [0.8, 0.95, 0]] });
  footwork(P, 0.5 + keyed(p, [[0.3, 0.38, 0.14], [0.38, 0.46, -0.14], [0.56, 0.7, 0.3], [0.8, 0.95, 0]]), { x: 0.12, sink: 0.08 * held(p, 0.62, 0.78), heel: 8 });
  return P;
}
// A shirt or a blouse: the fingers working down the buttons from the collar to the belt, a little dip of the hands
// on each, the tails pulled out of the waistband, then the shrug off the shoulders, each arm out behind, and the
// shirt let drop off the fingers to the floor.
function unButtonPose(p) {
  const P = stance(p, false), pick = Math.sin(TAU * 18 * p) * held(p, 0.04, 0.38), down = smooth(0.04, 0.4, p);
  for (const sd of ['R', 'L']) {
    const out = sd === 'R' ? [0.56, 0.64] : [0.62, 0.7], pull = sd === 'R' ? [0.62, 0.7] : [0.56, 0.64];
    armKeys(P, sd, p, [[0.02, 0.06, -50 + 26 * down + 3 * pick, 56, 0.02, -126 + 40 * down], [0.4, 0.46, 4, 30, -0.3, -50],
      [0.48, 0.56, 22, 10, -0.3, -32], [out[0], out[1], 34, 0, -0.2, -6], [pull[0], pull[1], -26, 58, 0.02, -72],
      [0.72, 0.8, -4, 10, -0.24, -10], REST_KEY(0.84, 0.96)], -10 - 14 * pick);
  }
  trunk(P, p, { spine: [[0.02, 0.1, 6], [0.4, 0.46, 10], [0.48, 0.56, -4], [0.72, 0.8, 4], [0.84, 0.96, 0]],
    chest: [[0.48, 0.56, -10], [0.6, 0.7, 0]],
    head: [[0.02, 0.1, 26 - 6 * (1 - down)], [0.4, 0.46, 22], [0.48, 0.56, -4], [0.56, 0.62, 12], [0.62, 0.7, -12], [0.72, 0.8, 16], [0.84, 0.96, 0]],
    twist: [[0.56, 0.62, 10], [0.62, 0.7, -10], [0.72, 0.8, 0]] });
  footwork(P, 0.5 + 0.12 * Math.sin(TAU * 1.5 * p) * (1 - held(p, 0.02, 0.4)), { x: 0.11, heel: 8 });
  return P;
}
// A tee, a sweater or a vest: the arms cross down to the hem at the opposite hips, peel it up the body and over the
// head with the back arching and the head ducking out of the neck, the arms going straight up out of the sleeves; it's
// swung out at arm's length and dropped, and a hand goes back over the hair to put it right.
function unOverheadPose(p) {
  const P = stance(p, false);
  for (const sd of ['R', 'L']) {
    armKeys(P, sd, p, [[0.03, 0.18, -4, 84, 0.2, -40], [0.22, 0.34, -96, 60, 0.18, -120], [0.34, 0.46, -172, 8, 0.06, -34],
      [0.48, 0.54, -168, 0, 0.02, -8], ...(sd === 'R' ? [[0.54, 0.66, -84, -10, -0.82, -6], [0.68, 0.74, -60, 0, -0.6, -10],
        [0.78, 0.88, -150, 40, 0.1, -110], REST_KEY(0.9, 0.99)] : [[0.54, 0.66, -30, 10, -0.18, -20], REST_KEY(0.7, 0.86)])]);
  }
  trunk(P, p, { spine: [[0.03, 0.18, 10], [0.22, 0.34, 2], [0.34, 0.46, -10], [0.48, 0.56, -4], [0.58, 0.7, 0]],
    chest: [[0.22, 0.34, -4], [0.34, 0.46, -10], [0.54, 0.66, 0]],
    head: [[0.03, 0.18, 22], [0.26, 0.36, 34], [0.4, 0.48, 30], [0.48, 0.54, -12], [0.56, 0.66, 4], [0.78, 0.88, 10], [0.9, 0.99, 0]],
    twist: [[0.54, 0.66, -18], [0.72, 0.84, 0]] });
  footwork(P, 0.5 + keyed(p, [[0.34, 0.46, -0.1], [0.54, 0.66, 0.24], [0.76, 0.9, 0]]), { x: 0.12, heel: 10, sink: 0.03 * held(p, 0.03, 0.2) });
  return P;
}
// A dress: a hand behind for the zip between the shoulder blades and down it to the waist, each strap slid off its
// shoulder by the other hand, then the hands at the hips working it down with a shimmy and the knees bending, and a
// foot lifted out of it, then the other, stepping clear.
function unDressPose(p) {
  const P = stance(p, false), shim = Math.sin(TAU * 6 * p) * held(p, 0.48, 0.64);
  armKeys(P, 'R', p, [[0.03, 0.12, 44, 76, -0.1, -138], [0.14, 0.3, 30, 70, -0.18, -96], [0.32, 0.4, -56, 80, 0.24, -136],
    [0.42, 0.48, -20, 30, -0.2, -40], [0.48, 0.56, -6, 22, -0.22, -18], [0.56, 0.66, -34, 22, -0.18, -12], REST_KEY(0.8, 0.94)]);
  armKeys(P, 'L', p, [[0.06, 0.14, -16, 10, -0.12, -40], [0.38, 0.46, -56, 80, 0.24, -136], [0.46, 0.52, -6, 22, -0.22, -18],
    [0.56, 0.66, -34, 22, -0.18, -12], REST_KEY(0.8, 0.94)]);
  trunk(P, p, { spine: [[0.03, 0.12, -4], [0.32, 0.4, 2], [0.48, 0.66, 30], [0.76, 0.9, 0]],
    chest: [[0.03, 0.12, -6], [0.32, 0.4, 4], [0.48, 0.66, 10], [0.76, 0.9, 0]],
    head: [[0.03, 0.12, -6], [0.32, 0.4, 14], [0.38, 0.46, 14], [0.48, 0.66, 26], [0.76, 0.9, 0]],
    twist: [[0.03, 0.12, 12], [0.3, 0.36, 0], [0.32, 0.4, -12], [0.38, 0.46, 12], [0.48, 0.52, 0]], tilt: [[0.32, 0.4, 8], [0.38, 0.46, -8], [0.48, 0.52, 0]] });
  setR(P, 'pelvis', 0, 8 * DEG * shim, 6 * DEG * shim);
  const stepL = held(p, 0.66, 0.72), stepR = held(p, 0.74, 0.8);
  footwork(P, 0.5 + 0.1 * shim - 0.34 * stepL + 0.34 * stepR, { x: 0.11, sink: 0.12 * held(p, 0.5, 0.66), dz: -0.04 * held(p, 0.5, 0.66), heel: 8, liftL: 0.12 * stepL, liftR: 0.12 * stepR });
  return P;
}
// Trousers: the belt and the fly undone at the belly, thumbs in the waistband, pushed down the thighs with a bend of
// the knees and the back, then balanced on one foot to pull a leg out with both hands, the other, and up.
function unTrousersPose(p) {
  const P = stance(p, false), fiddle = Math.sin(TAU * 14 * p) * held(p, 0.03, 0.2);
  const legL = held(p, 0.46, 0.58), legR = held(p, 0.64, 0.76);
  for (const sd of ['R', 'L']) {
    armKeys(P, sd, p, [[0.02, 0.08, -18 + 3 * fiddle, 62, 0.02, -88], [0.22, 0.28, -4, 26, -0.18, -36], [0.28, 0.44, -36, 22, -0.14, -14],
      [0.46, 0.54, -56, 34, 0.02, -24], [0.58, 0.64, -40, 22, -0.12, -14], [0.64, 0.72, -56, 34, 0.02, -24], REST_KEY(0.8, 0.94)], -10 - 10 * fiddle);
  }
  trunk(P, p, { spine: [[0.02, 0.1, 10], [0.22, 0.44, 40], [0.46, 0.54, 34], [0.8, 0.94, 0]],
    chest: [[0.22, 0.44, 10], [0.8, 0.94, 0]], head: [[0.02, 0.1, 28], [0.22, 0.44, 22], [0.8, 0.94, 0]],
    twist: [[0.46, 0.54, 8], [0.62, 0.72, -8], [0.78, 0.9, 0]] });
  footwork(P, 0.5 - 0.42 * legL + 0.42 * legR, { x: 0.11, sink: 0.16 * held(p, 0.24, 0.8), dz: -0.06 * held(p, 0.24, 0.8), heel: 6, liftL: 0.2 * legL, liftR: 0.2 * legR });
  return P;
}
// A skirt: the right hand finds the zip at the hip and draws it down, both hands at the waist easing it over the
// hips as they sway, let go so it drops, and a step forward out of it, one foot then the other.
function unSkirtPose(p) {
  const P = stance(p, false), sway = Math.sin(TAU * 4 * p) * held(p, 0.2, 0.42);
  armKeys(P, 'R', p, [[0.03, 0.12, -6, 70, -0.24, -72], [0.12, 0.2, -2, 64, -0.26, -46], [0.2, 0.3, -4, 30, -0.2, -32],
    [0.3, 0.44, -22, 26, -0.16, -12], [0.46, 0.52, -10, 0, -0.2, -10], REST_KEY(0.6, 0.76)]);
  armKeys(P, 'L', p, [[0.03, 0.12, -10, 20, -0.14, -40], [0.2, 0.3, -4, 30, -0.2, -32], [0.3, 0.44, -22, 26, -0.16, -12],
    [0.46, 0.52, -10, 0, -0.2, -10], REST_KEY(0.6, 0.76)]);
  trunk(P, p, { spine: [[0.03, 0.12, 6], [0.2, 0.44, 20], [0.48, 0.56, 6], [0.7, 0.86, 0]], tilt: [[0.03, 0.12, -6], [0.18, 0.24, 0]],
    head: [[0.03, 0.12, 24], [0.2, 0.44, 20], [0.48, 0.56, 14], [0.7, 0.86, 0]], twist: [[0.03, 0.12, -10], [0.18, 0.24, 0]] });
  setR(P, 'pelvis', 0, 10 * DEG * sway, 8 * DEG * sway);
  const stepL = held(p, 0.5, 0.58), stepR = held(p, 0.6, 0.68);
  footwork(P, 0.5 + 0.16 * sway - 0.34 * stepL + 0.34 * stepR, { x: 0.11, sink: 0.05 * held(p, 0.2, 0.44), heel: 10, liftL: 0.1 * stepL, liftR: 0.1 * stepR });
  return P;
}
// Shoes: the weight onto one foot, the other heel brought up behind and the hand reaching back and down for it to
// work the shoe off, then the same the other side, and the bare feet set down flat.
function unShoesPose(p) {
  const P = stance(p, false), a = held(p, 0.06, 0.36), b = held(p, 0.46, 0.76), tugA = Math.sin(TAU * 10 * p) * held(p, 0.18, 0.32), tugB = Math.sin(TAU * 10 * p) * held(p, 0.58, 0.72);
  // the left foot up behind and the right hand to it; then the right foot and the left hand
  armKeys(P, 'R', p, [[0.06, 0.18, 18 + 6 * tugA, -30, -0.3, -8], [0.36, 0.44, -10, 0, -0.5, -10], [0.46, 0.56, -10, 0, -0.62, -6], REST_KEY(0.78, 0.9)]);
  armKeys(P, 'L', p, [[0.06, 0.16, -10, 0, -0.62, -6], [0.36, 0.44, -10, 0, -0.1, -12], [0.46, 0.58, 18 + 6 * tugB, -30, -0.3, -8], REST_KEY(0.78, 0.9)]);
  trunk(P, p, { spine: [[0.06, 0.18, 30], [0.36, 0.44, 8], [0.46, 0.58, 30], [0.78, 0.9, 0]], tilt: [[0.06, 0.18, -10], [0.36, 0.44, 0], [0.46, 0.58, 10], [0.78, 0.9, 0]],
    head: [[0.06, 0.18, 22], [0.36, 0.44, 6], [0.46, 0.58, 22], [0.78, 0.9, 0]], twist: [[0.06, 0.18, -22], [0.36, 0.44, 0], [0.46, 0.58, 22], [0.78, 0.9, 0]] });
  footwork(P, 0.5 - 0.44 * a + 0.44 * b, { x: 0.12, sink: 0.05 * (a + b), heel: 10, liftL: 0.22 * a, liftR: 0.22 * b });
  return P;
}
// Stockings or socks: a foot lifted and the body folded down to it, both hands rolling the top down the leg to the
// ankle and peeling it off the toe; then the other leg.
function unHosePose(p) {
  const P = stance(p, false), a = held(p, 0.04, 0.4), b = held(p, 0.5, 0.86), rollA = smooth(0.1, 0.36, p), rollB = smooth(0.56, 0.82, p), roll = rollA * (1 - smooth(0.4, 0.5, p)) + rollB;
  for (const sd of ['R', 'L']) {
    const f = -40 - 26 * roll, el = -40 + 30 * roll;
    armKeys(P, sd, p, [[0.04, 0.12, f, 30, 0.02, el], [0.4, 0.48, -14, 10, -0.14, -16], [0.5, 0.58, f, 30, 0.02, el], REST_KEY(0.88, 0.97)]);
  }
  const fold = 24 + 30 * roll;
  trunk(P, p, { spine: [[0.04, 0.12, fold], [0.4, 0.48, 6], [0.5, 0.58, fold], [0.88, 0.97, 0]], chest: [[0.04, 0.12, 12], [0.88, 0.97, 0]],
    head: [[0.04, 0.12, 30], [0.4, 0.48, 6], [0.5, 0.58, 30], [0.88, 0.97, 0]], twist: [[0.04, 0.12, -10], [0.4, 0.48, 0], [0.5, 0.58, 10], [0.88, 0.97, 0]] });
  footwork(P, 0.5 - 0.44 * a + 0.44 * b, { x: 0.12, sink: 0.1 * (a + b), dz: -0.05 * (a + b), heel: 6, liftL: (0.16 + 0.1 * rollA) * a, liftR: (0.16 + 0.1 * rollB) * b });
  return P;
}
// A bra: both hands behind to the clasp, a small fumble at it, the hands brought round to hold the cups to the chest,
// a strap slipped off each shoulder in turn, a beat held, and then the arm out to the side to let it drop.
function unBraPose(p) {
  const P = stance(p, false), fumble = Math.sin(TAU * 16 * p) * held(p, 0.16, 0.28);
  for (const sd of ['R', 'L']) {
    const strap = sd === 'R' ? [0.44, 0.52] : [0.52, 0.6];
    armKeys(P, sd, p, [[0.03, 0.16, 38 + 3 * fumble, 76, -0.1, -132], [0.3, 0.42, -30, 66, 0.08, -118], [strap[0], strap[1], -34, 60, 0.02, -104],
      ...(sd === 'R' ? [[0.64, 0.72, -60, -4, -0.7, -10], REST_KEY(0.78, 0.94)] : [[0.64, 0.72, -26, 54, 0.04, -110], REST_KEY(0.84, 0.98)])]);
  }
  trunk(P, p, { spine: [[0.03, 0.16, -6], [0.3, 0.42, 6], [0.64, 0.72, 0]], chest: [[0.03, 0.16, -12], [0.3, 0.42, 4], [0.64, 0.72, -2], [0.84, 0.98, 0]],
    head: [[0.03, 0.16, 8], [0.3, 0.42, 16], [0.44, 0.52, 18], [0.64, 0.72, 4], [0.84, 0.98, 0]],
    twist: [[0.44, 0.52, 10], [0.52, 0.6, -10], [0.64, 0.72, -14], [0.78, 0.9, 0]], tilt: [[0.44, 0.52, 8], [0.52, 0.6, -8], [0.62, 0.68, 0]] });
  // the shoulders roll forward out of each strap
  setR(P, 'uarmR', 0, 0, -0.12 * held(p, 0.42, 0.52)); setR(P, 'uarmL', 0, 0, 0.12 * held(p, 0.5, 0.6));
  footwork(P, 0.5 + 0.1 * Math.sin(TAU * 2 * p), { x: 0.11, heel: 14 });
  return P;
}
// Briefs: thumbs in at the hips, pushed down the thighs with a straight-legged fold, let go at the knee to fall, a foot
// stepped out of them and then the other.
function unPantsPose(p) {
  const P = stance(p, false), down = smooth(0.12, 0.42, p), stepL = held(p, 0.5, 0.6), stepR = held(p, 0.6, 0.7);
  for (const sd of ['R', 'L']) {
    armKeys(P, sd, p, [[0.03, 0.12, -6, 26, -0.2, -34], [0.12, 0.42, -6 - 40 * down, 22, -0.14, -14], [0.44, 0.52, -24, 10, -0.16, -10], REST_KEY(0.72, 0.9)]);
  }
  trunk(P, p, { spine: [[0.12, 0.42, 52], [0.5, 0.66, 10], [0.74, 0.9, 0]], chest: [[0.12, 0.42, 10], [0.74, 0.9, 0]], head: [[0.03, 0.12, 20], [0.12, 0.42, 18], [0.74, 0.9, 0]] });
  footwork(P, 0.5 - 0.34 * stepL + 0.34 * stepR, { x: 0.1, sink: 0.04 * held(p, 0.12, 0.46), dz: -0.04 * held(p, 0.12, 0.46), heel: 10, liftL: 0.1 * stepL, liftR: 0.1 * stepR });
  return P;
}
// A hat: the right hand up to the brim, the hat lifted off and brought down to the side, the left smoothing the hair.
function unHatPose(p) {
  const P = stance(p);
  armKeys(P, 'R', p, [[0.04, 0.24, -150, 22, 0.02, -104], [0.3, 0.42, -164, 18, 0.0, -70], [0.44, 0.62, -30, 30, -0.12, -40], REST_KEY(0.7, 0.92)]);
  armKeys(P, 'L', p, [[0.44, 0.56, -150, 40, 0.1, -118], REST_KEY(0.7, 0.9)]);
  trunk(P, p, { head: [[0.04, 0.24, 8], [0.3, 0.42, -4], [0.44, 0.56, 12], [0.7, 0.9, 0]] });
  return P;
}
// A scarf, a tie or a necklace: a hand at the knot at the throat working it loose, the other drawing the end out and
// round, and the whole of it pulled clear and let hang from one hand.
function unScarfPose(p) {
  const P = stance(p), work = Math.sin(TAU * 10 * p) * held(p, 0.08, 0.3), loop = held(p, 0.34, 0.6), spin = TAU * 2 * smooth(0.34, 0.6, p);
  armKeys(P, 'L', p, [[0.04, 0.12, -56 + 3 * work, 56, 0.06, -132], [0.34, 0.42, -30, 30, -0.12, -60], REST_KEY(0.72, 0.9)]);
  armKeys(P, 'R', p, [[0.04, 0.12, -60, 50, 0.04, -130], [0.34, 0.42, -110 + 20 * Math.sin(spin) * loop, 20, -0.2 - 0.1 * Math.cos(spin) * loop, -70], [0.62, 0.7, -40, 10, -0.4, -10], REST_KEY(0.8, 0.96)]);
  trunk(P, p, { head: [[0.04, 0.12, 16], [0.34, 0.42, -6], [0.62, 0.7, 6], [0.8, 0.96, 0]] });
  return P;
}
// Gloves: each finger of the left glove tugged loose by the right hand, the glove drawn off, and then the right.
function unGlovesPose(p) {
  const P = stance(p), tug = Math.sin(TAU * 18 * p) * (held(p, 0.06, 0.34) + held(p, 0.5, 0.8)), off1 = held(p, 0.36, 0.44), off2 = held(p, 0.8, 0.88);
  armKeys(P, 'L', p, [[0.04, 0.12, -40, 40, 0.0, -96], [0.44, 0.5, -34, 46, 0.04, -100 - 6 * tug], REST_KEY(0.88, 0.98)], -10 + 8 * tug);
  armKeys(P, 'R', p, [[0.04, 0.12, -36, 46, 0.04, -100 - 6 * tug - 30 * off1], [0.44, 0.5, -40, 40, 0.0, -96], [0.5, 0.8, -40, 40, 0.0, -96 + 30 * off2], REST_KEY(0.88, 0.98)], -10 + 8 * tug);
  trunk(P, p, { head: [[0.04, 0.12, 24], [0.88, 0.98, 0]], spine: [[0.04, 0.12, 6], [0.88, 0.98, 0]] });
  return P;
}
// A belt: the buckle worked open at the belly and the belt drawn out of its loops with one long pull to the side.
function unBeltPose(p) {
  const P = stance(p), work = Math.sin(TAU * 12 * p) * held(p, 0.04, 0.34), pull = smooth(0.4, 0.62, p);
  armKeys(P, 'L', p, [[0.04, 0.12, -18 + 2 * work, 62, 0.02, -86], REST_KEY(0.44, 0.6)]);
  armKeys(P, 'R', p, [[0.04, 0.12, -18 + 2 * work, 62, 0.02, -86], [0.4, 0.62, -50 + 20 * pull, -10, -0.9, -6], REST_KEY(0.76, 0.94)]);
  trunk(P, p, { head: [[0.04, 0.12, 26], [0.4, 0.62, 10], [0.76, 0.94, 0]], twist: [[0.4, 0.62, -16], [0.76, 0.94, 0]], spine: [[0.04, 0.12, 8], [0.76, 0.94, 0]] });
  return P;
}
// Leaning out from the pole on one straight arm, the right leg hooked round it and the head hung back,
// swinging out and in.
function poleLeanPose(p) {
  const P = stance(p, false), s = Math.sin(TAU * p), k = 0.5 + 0.5 * s;
  arm(P, 'R', -128 + 10 * s, 8, -0.06, -6, -10);
  arm(P, 'L', -60 - 50 * k, -30, 0.55 + 0.2 * k, -20, -6);
  setR(P, 'pelvis', -6 * DEG * k, 14 * DEG * s, 6 * DEG);
  // standing on the left alone, the right leg hooked round the pole; held up by the arm, the hips can go back
  // past the foot as she swings out
  for (const b of ['thighR', 'shinR', 'footR', 'toeR']) zeroR(P, b);
  setR(P, 'thighR', (-48 - 14 * k) * DEG, 10 * DEG, -10 * DEG); setR(P, 'shinR', (72 + 10 * k) * DEG, 0, 0); setR(P, 'footR', 30 * DEG, 0, 0);
  plant(P, { L: { x: 0.07, z: -0.02, turn: 10 }, R: { air: true } }, { shift: 0.9, sink: 0.02 + 0.02 * k, dz: -0.06 * k });
  setR(P, 'spine', (-10 - 8 * k) * DEG, 0, 4 * DEG); setR(P, 'chest', (-8 - 6 * k) * DEG, -6 * DEG * s, 0);
  setR(P, 'neck', -10 * DEG * k, 0, 0); setR(P, 'head', (-10 - 12 * k) * DEG, 8 * DEG * s, 0);
  return P;
}
// Cold: the arms wrapped tight, hunched, shaking.
function shiverPose(p) {
  const P = takeArms(stance(p), waitPose(p), ['uarmR', 'farmR', 'handR', 'uarmL', 'farmL', 'handL']);
  setR(P, 'farmR', -10 * DEG, 0, 0); setR(P, 'farmL', -10 * DEG, 0, 0);
  setR(P, 'spine', 4 * DEG, 0, 0); setR(P, 'chest', 6 * DEG, 0, 1.2 * DEG * Math.sin(60 * TAU * p));
  setR(P, 'neck', 8 * DEG, 0, 0); setR(P, 'head', 6 * DEG, 1.5 * DEG * Math.sin(52 * TAU * p), 0);
  return P;
}
// ── More to do with nothing to do, and what a room too cold or too hot does to somebody (ACTOR_IDLES). ──
const ARM6 = ['uarmR', 'farmR', 'handR', 'uarmL', 'farmL', 'handL'];
// Hands in the pockets, rocking from the heels to the toes.
function rockPose(p) {
  const P = pocketsPose(p), r = Math.sin(2 * TAU * p);
  P.root[1] += 0.01 * Math.max(0, r); P.root[2] += 0.012 * r;
  setR(P, 'chest', -2 * DEG * r, 0, 0);
  return P;
}
// Rubbing the eyes with the heel of the right hand, the head down into it.
const rubK = (p) => held(p, 0.1, 0.6);
function rubFacePose(p) {
  const P = stance(p), k = rubK(p), w = k * Math.sin(10 * TAU * p);
  armTo(P, 'L', 'hangL'); armTo(P, 'R', 'hangR', 'browR', k);
  setR(P, 'handR', 5 * DEG * w, 0, 4 * DEG * w);
  setR(P, 'neck', 3 * DEG * k, 0, 0); setR(P, 'head', 6 * DEG * k, -4 * DEG * k, 0);
  return P;
}
// Cracking the knuckles: the hands together at the belt, a squeeze, and another, the head down to watch.
function knucklesPose(p) {
  const P = stance(p), k = held(p, 0.08, 0.7), sq = bump(p, 0.3, 0.03) + bump(p, 0.52, 0.03);
  armTo(P, 'L', 'hangL', 'claspL', k); armTo(P, 'R', 'hangR', 'claspR', k);
  setR(P, 'farmL', -5 * DEG * sq, 0, 0); setR(P, 'farmR', -5 * DEG * sq, 0, 0);
  setR(P, 'head', (10 * k + 3 * sq) * DEG, 0, 0);
  return P;
}
// Rolling the shoulders and the neck loose, the arms hanging.
function rollPose(p) {
  const P = stance(p), k = held(p, 0.08, 0.74), a = 2 * TAU * p;
  armTo(P, 'L', 'hangL'); armTo(P, 'R', 'hangR');
  setR(P, 'uarmL', 7 * DEG * k * Math.sin(a), 0, 0.05 * k * Math.cos(a)); setR(P, 'uarmR', 7 * DEG * k * Math.sin(a + 0.6), 0, -0.05 * k * Math.cos(a + 0.6));
  setR(P, 'chest', 3 * DEG * k * Math.cos(a), 0, 2 * DEG * k * Math.sin(a));
  setR(P, 'neck', 7 * DEG * k * Math.cos(a), 0, 9 * DEG * k * Math.sin(a)); setR(P, 'head', 5 * DEG * k * Math.cos(a), 0, 6 * DEG * k * Math.sin(a));
  return P;
}
// Arms folded and a foot tapping.
function tapPose(p) {
  const P = waitPose(p), tap = Math.max(0, Math.sin(8 * TAU * p)) * held(p, 0.1, 0.7);
  // the right toes tapping, the heel down where it is and the weight on the left
  return plant(P, { L: IDLE_FEET.L, R: { ...IDLE_FEET.R, heel: -16 * tap } }, { weight: 0.62 });
}
// Stooping for something on the floor: the knees give and part, the back goes over, the right hand goes down to
// it with the left on the knee, and up again with it.
const stoopK = (p) => smooth(0.12, 0.34, p) * (1 - smooth(0.5, 0.74, p));
function pickUpPose(p) {
  const P = stance(p, false), k = stoopK(p);
  // down over the feet where they are, onto the balls, the hips going back as the back goes over
  plant(P, { L: { ...IDLE_FEET.L, heel: 22 * k }, R: { ...IDLE_FEET.R, heel: 16 * k } }, { weight: 0.45, sink: 0.42 * k, dz: -0.1 * k });
  setR(P, 'spine', 40 * DEG * k, 0, 0); setR(P, 'chest', 18 * DEG * k, 0, 0);
  arm(P, 'R', -2 - 62 * k, 0, -0.07, -10 + 4 * k, -6);
  arm(P, 'L', -2 - 34 * k, -18 * k, 0.07 + 0.12 * k, -12 - 44 * k, -8);
  setR(P, 'neck', -8 * DEG * k, 0, 0); setR(P, 'head', 6 * DEG * k, 0, 0);
  return P;
}
// A crate off the floor and up onto a stack (gl/figure-reach.js crateAt carries the crate and puts the palms on it).
// A man who lifts for a living: feet set either side of it, a proper squat with the back flat and the chin up, a
// breath held, the legs doing the work and the box coming up slow at first, a hitch at the chest, then up on the toes
// to push it out over the lip, set down, a shove to square it, and both hands to the small of his back for the stretch.
const crateSquat = (p) => smooth(0.07, 0.26, p) * (1 - smooth(0.33, 0.5, p));
const cratePush = (p) => smooth(0.56, 0.7, p) * (1 - smooth(0.8, 0.9, p));
const crateStrain = (p) => smooth(0.3, 0.38, p) * (1 - smooth(0.5, 0.56, p)) + 0.8 * smooth(0.58, 0.64, p) * (1 - smooth(0.72, 0.78, p));
const crateStretch = (p) => smooth(0.84, 0.92, p) * (1 - 0.35 * smooth(0.97, 1, p));
function shelveCratePose(p) {
  const P = stance(p, false), q = crateSquat(p), u = cratePush(p), st = crateStrain(p), x = crateStretch(p);
  // (a tremor through him under the load, gone the moment it's down)
  const sh = st * 0.9 * Math.sin(p * 190);
  // feet wider and turned out for the squat; the left steps in under the stack for the push, picked up and put down
  // (and stepped back the same way at the end, picked up: a foot dragged back along the floor slides)
  const step = smooth(0.56, 0.66, p), back = smooth(0.91, 0.985, p), lift = 0.07 * (Math.sin(Math.PI * step) + Math.sin(Math.PI * back));
  plant(P, {
    L: { x: 0.15 + 0.03 * q, z: 0.04 + 0.16 * (step - back), turn: 16, heel: 12 * u, lift },
    R: { x: -0.15 - 0.03 * q, z: -0.04, turn: 14, heel: 18 * u },
  }, { weight: 0.5 + 0.12 * u, sink: 0.46 * q + 0.03 * st * (1 - q), dz: -0.16 * q + 0.07 * u });
  // the back kept flat through the squat (bent at the hips, not the spine), over the box for the push, arched after
  setR(P, 'spine', (24 * q + 16 * u - 12 * x + sh) * DEG, 0, 0);
  setR(P, 'chest', (2 * q + 8 * u - 8 * x) * DEG, 0, 0);
  // the arms roughly where the crate is: figure-reach.js puts the palms on it
  const down = q, hold = smooth(0.36, 0.5, p) * (1 - smooth(0.8, 0.86, p));
  arm(P, 'R', -2 - 34 * down - 50 * hold - 30 * u + 40 * x, 10 * hold, -0.12 - 0.08 * hold - 0.3 * x, -12 - 40 * hold - 60 * x, -8);
  arm(P, 'L', -2 - 34 * down - 50 * hold - 30 * u + 40 * x, -10 * hold, 0.12 + 0.08 * hold + 0.3 * x, -12 - 40 * hold - 60 * x, -8);
  // the chin up under the load and the eyes on the stack; tipped back into the stretch, a roll of the neck after
  setR(P, 'neck', (-14 * q - 6 * st) * DEG, 0, 0);
  setR(P, 'head', (-8 * q - 6 * u - 16 * x + 4 * sh) * DEG, 8 * x * Math.sin(TAU * 2 * p) * DEG, 0);
  return P;
}
// Touching the toes: the legs straight, the hips high and back, folded at the hip with the back rounding over and
// the hands at the ankles. Held, so a still frame of it shows the seat under a full stretch (the Figure Lab).
function toeTouchPose(p) {
  const P = stance(p, false), br = Math.sin(TAU * p);
  // the fold is at the hip: the pelvis goes over and the thighs turn back by as much, so the legs stay plumb
  setR(P, 'pelvis', 72 * DEG, 0, 0); setR(P, 'thighL', -72 * DEG, 0, 0.04); setR(P, 'thighR', -72 * DEG, 0, -0.04);
  P.root[2] -= 0.14;
  setR(P, 'spine', (16 + br) * DEG, 0, 0); setR(P, 'chest', 10 * DEG, 0, 0);
  arm(P, 'R', -84, 0, -0.1, -6, -4); arm(P, 'L', -84, 0, 0.1, -6, -4);
  setR(P, 'neck', -10 * DEG, 0, 0); setR(P, 'head', -8 * DEG, 0, 0);
  return P;
}
// Squats, two a cycle: down with the arms out in front for balance, and up.
function squatsPose(p) {
  const P = stance(p, false), k = 0.5 - 0.5 * Math.cos(2 * TAU * p);
  // a proper squat: feet shoulder-width and turned out, flat, the hips back and down, the arms out to balance
  plant(P, { L: { x: 0.15, z: 0.02, turn: 15 }, R: { x: -0.15, z: 0.02, turn: 15 } }, { sink: 0.36 * k, dz: -0.13 * k });
  setR(P, 'spine', 22 * DEG * k, 0, 0);
  arm(P, 'R', -2 - 80 * k, 0, -0.07, -12, -6); arm(P, 'L', -2 - 80 * k, 0, 0.07, -12, -6);
  setR(P, 'head', -10 * DEG * k, 0, 0);
  return P;
}
// Cold, not yet shaking: hunched, the arms folded tight and the hands rubbing the upper arms.
function coldRubPose(p) {
  const P = takeArms(stance(p), waitPose(p), ARM6), r = Math.sin(7 * TAU * p) * held(p, 0.05, 0.8);
  setR(P, 'farmR', (-8 + 5 * r) * DEG, 0, 0); setR(P, 'farmL', (-8 - 5 * r) * DEG, 0, 0);
  setR(P, 'spine', 4 * DEG, 0, 0); setR(P, 'chest', 5 * DEG, 0, 0);
  setR(P, 'neck', 6 * DEG, 0, 0); setR(P, 'head', 5 * DEG, 10 * DEG * Math.sin(TAU * p), 0);
  return P;
}
// Blowing into cupped hands: both up to the mouth, the head down to them, a breath and another.
const blowK = (p) => held(p, 0.12, 0.7);
const puffK = (p) => blowK(p) * Math.max(0, Math.sin(3 * TAU * p));
function coldBlowPose(p) {
  const P = stance(p), k = blowK(p), puff = puffK(p);
  armTo(P, 'L', 'hangL', 'cupL', k); armTo(P, 'R', 'hangR', 'cupR', k);
  setR(P, 'spine', 3 * DEG * k, 0, 0); setR(P, 'chest', (5 * k + 2 * puff) * DEG, 0, 0);
  setR(P, 'neck', 8 * DEG * k, 0, 0); setR(P, 'head', 12 * DEG * k, 0, 0);
  return P;
}
// Stamping the feet with the arms wrapped: one knee up and down, then the other, shaking all the while.
function coldStampPose(p) {
  const P = shiverPose(p), s = Math.sin(3 * TAU * p), a = Math.max(0, s) ** 2, b = Math.max(0, -s) ** 2;
  // stamping: each foot straight up and down on its own spot, the weight onto the other one while it's up
  return plant(P, { L: { ...IDLE_FEET.L, lift: 0.07 * a, heel: 12 * a }, R: { ...IDLE_FEET.R, lift: 0.07 * b, heel: 12 * b } },
    { weight: 0.5 + 0.45 * (Math.max(0, -s) ** 0.6 - Math.max(0, s) ** 0.6), sink: 0.015 });
}
// Too hot: fanning the face with the right hand, the head back.
function hotFanPose(p) {
  const P = stance(p), k = held(p, 0.08, 0.76), w = k * Math.sin(20 * TAU * p);
  armTo(P, 'L', 'hangL'); armTo(P, 'R', 'hangR', 'mouthR', 0.85 * k);
  setR(P, 'farmR', 3 * DEG * w, 0, 0); setR(P, 'handR', 0, 0, 22 * DEG * w);
  setR(P, 'chest', -2 * DEG * k, 0, 0); setR(P, 'head', -7 * DEG * k, 5 * DEG * k, 0);
  return P;
}
// The back of the wrist across the forehead and away, and a breath out after it.
function hotBrowPose(p) {
  const P = stance(p), k = held(p, 0.12, 0.5), sweep = smooth(0.2, 0.5, p), out = held(p, 0.62, 0.8);
  armTo(P, 'L', 'hangL'); armTo(P, 'R', 'hangR', 'browR', k);
  setR(P, 'uarmR', 0, (10 - 20 * sweep) * DEG * k, 0);
  setR(P, 'chest', 3 * DEG * out, 0, 0);
  setR(P, 'head', (8 * k + 5 * out) * DEG, (6 - 12 * sweep) * DEG * k, 0);
  return P;
}
// A finger in the collar, pulling it off the neck, the chin up and going round.
function hotTugPose(p) {
  const P = stance(p), k = held(p, 0.1, 0.7), tug = k * Math.max(0, Math.sin(4 * TAU * p));
  armTo(P, 'L', 'hangL'); armTo(P, 'R', 'hangR', 'collarR', k);
  setR(P, 'farmR', 7 * DEG * tug, 0, 0);
  setR(P, 'neck', -4 * DEG * k, 0, 0); setR(P, 'head', -8 * DEG * k, 10 * DEG * k * Math.sin(TAU * p), 0);
  return P;
}
// Hands on the hips, the head hung back, blowing out.
const sagK = (p) => held(p, 0.15, 0.6);
function hotSagPose(p) {
  const P = stance(p), k = sagK(p);
  armTo(P, 'L', 'hipL'); armTo(P, 'R', 'hipR');
  setR(P, 'chest', -4 * DEG * k, 0, 0); setR(P, 'neck', -6 * DEG * k, 0, 0);
  setR(P, 'head', (4 - 16 * k) * DEG, 6 * DEG * Math.sin(TAU * p), 0);
  return P;
}

// A cough into the hand, three of them.
const coughK =(p) => bump(p, 0.22, 0.02) + bump(p, 0.3, 0.02) + 0.8 * bump(p, 0.4, 0.025);
function coughPose(p) {
  const P = stance(p), k = held(p, 0.1, 0.55), c = coughK(p);
  armTo(P, 'L', 'hangL');
  handToMouth(P, 0.9 * k);
  setR(P, 'chest', 12 * DEG * c, 0, 0); setR(P, 'head', 10 * DEG * c, 0, 0);
  return P;
}
// On guard: the feet apart, the hands together low in front, the chest up, the head going round the room.
// At a dancer's pole, which stands a quarter of a metre in front of her: the right hand high on it, the
// weight on the left leg with the right knee bent and its heel up, the hips rolling round the pole once every four
// beats over sixteen, the chest a little behind them and the body leaning back, the left hand drawn up the body
// and away through the second half.
function poleHoldPose(p) {
  const P = stance(p, false), s = Math.sin(4 * TAU * p), c = Math.cos(4 * TAU * p), dip = onBeat(p, 16, 5), up = Math.sin(Math.PI * Math.max(0, 2 * p - 1)) ** 2;
  // the hips go round the pole over feet that stay put: mostly on the left, the right up on its ball with the
  // knee in, the weight easing onto it as the hips come round that side
  setR(P, 'pelvis', 3 * dip * DEG, 12 * DEG * s, 3 * DEG * c);
  footwork(P, 0.8 - 0.12 * Math.max(0, -s), { x: 0.1, z: -0.05, sink: 0.015 + 0.025 * dip, dx: 0.03 * s, dz: 0.03 * c, heel: 34, hike: 9 });
  arm(P, 'R', -152, 8, -0.08, -18, -10);
  arm(P, 'L', -26 + 12 * c - 120 * up, -30 + 40 * up, 0.26 + 0.2 * up, -58 + 30 * up, -10);
  setR(P, 'spine', -6 * DEG, -4 * DEG * Math.sin(4 * TAU * p - 0.8), 0); setR(P, 'chest', -6 * DEG, -8 * DEG * Math.sin(4 * TAU * p - 1.4), -4 * DEG * s);
  setR(P, 'head', (-8 - 8 * up) * DEG, 12 * DEG * Math.sin(4 * TAU * p - 1.9), 5 * DEG * s);
  return P;
}
// A kick at the pole over sixteen beats: the right hand high on it and the weight on the right foot, the left leg
// swept up and round in a fan through the second bar with the body leaning back from it and the left arm out for
// balance, then down and a hip roll till the end.
function poleKickPose(p) {
  const P = stance(p, false), k = smooth(0.2, 0.36, p) * (1 - smooth(0.48, 0.62, p)), arc = Math.sin(Math.PI * smooth(0.2, 0.62, p)), s = Math.sin(4 * TAU * p) * (1 - k);
  // the weight goes all onto the right foot before the kick (`ready`) and stays there till the leg's down, so the
  // kick comes off a leg that's already carrying her; then it's the hips swaying from foot to foot again
  const ready = smooth(0.12, 0.2, p) * (1 - smooth(0.62, 0.7, p));
  setR(P, 'pelvis', -8 * k * DEG, 10 * DEG * s, 0);
  // the foot comes straight up off its spot first, the knee leading, and only clear of the floor does the leg open
  // out into the fan; down, the same in reverse, so the foot lands where it left
  const off = smooth(0, 0.4, k), out = smooth(0.3, 1, k);
  footwork(P, mixN(0.5 + 0.3 * s, 0.04, ready), { x: 0.1, sink: 0.02, dx: 0.02 * s, dz: -0.04 * k, heel: 30, hike: 8, liftL: 0.2 * off });
  liftLeg(P, 'L', out, [-78, 0, 2 + 34 * arc], [6, 0, 0], [30, 0, 0]);
  setR(P, 'spine', -10 * k * DEG, 0, -4 * DEG * s); setR(P, 'chest', -10 * k * DEG, -6 * DEG * s, 0);
  arm(P, 'R', -152 + 10 * k, 8, -0.08, -18 + 10 * k, -10);
  arm(P, 'L', -26 - 54 * k, -30 + 20 * k, 0.26 + 0.8 * k, -58 + 46 * k, -10);
  setR(P, 'head', (-8 - 10 * k) * DEG, 10 * DEG * s, 0);
  return P;
}
// Both hands high on the pole, sinking slowly to a squat with the knees apart and the back arched, and up again.
function poleSlidePose(p) {
  const P = stance(p, false), k = 0.5 - 0.5 * Math.cos(TAU * p);
  // down the pole into a squat over a wide stance, toes and knees out, onto the balls of the feet at the bottom;
  // she's holding the pole, so the hips can stay further forward than a free squat's
  plant(P, { L: { x: 0.19, z: 0.1, ball: true, turn: 28, heel: 26 * k * k }, R: { x: -0.19, z: 0.1, ball: true, turn: 28, heel: 26 * k * k } },
    { sink: 0.42 * k, dz: -0.05 * k });
  arm(P, 'R', -166 + 40 * k, 4, -0.06, -10 - 30 * k, -10); arm(P, 'L', -166 + 40 * k, -4, 0.06, -10 - 30 * k, -10);
  setR(P, 'spine', (-8 + 22 * k) * DEG, 0, 0); setR(P, 'chest', -6 * DEG * (1 - k), 0, 0);
  setR(P, 'head', (-14 + 18 * k) * DEG, 0, 0);
  return P;
}

// Pressed to the pole over sixteen beats: she steps in to it a foot at a time, both hands high on it, the hips and
// then the chest brought against it, and a slow roll goes up her from the knees to the head every two beats with the
// pole there to roll against; through the middle the left leg comes up and wraps it, the weight all on the right, and
// down again; and she steps back out. What she has on it is POLE_TOUCH's: actor-pole.js brings those parts in until they
// press it, and gl/figure-hd.js flattens her where they do.
const stepTo = (p, t0, t1) => { const u = smooth(t0, t1, p); return { u, lift: 0.07 * Math.sin(Math.PI * clamp01((p - t0) / (t1 - t0))) }; };
const hugIn = (p) => smooth(0.02, 0.12, p) * (1 - smooth(0.88, 0.98, p));
const hugWrap = (p) => smooth(0.38, 0.5, p) * (1 - smooth(0.66, 0.78, p));
// (the weight goes onto the right before the left comes up, and stays there till it's down)
const hugReady = (p) => smooth(0.32, 0.38, p) * (1 - smooth(0.78, 0.84, p));
function poleHugPose(p) {
  const P = stance(p, false), inn = hugIn(p), wr = hugWrap(p), w = (ph) => Math.sin(8 * TAU * p - ph) * inn * (1 - 0.6 * wr);
  // the steps in and out: the left in then the right, and out the other way about, each foot lifted as it goes
  const inL = stepTo(p, 0.02, 0.07), inR = stepTo(p, 0.07, 0.12), outR = stepTo(p, 0.88, 0.93), outL = stepTo(p, 0.93, 0.98);
  const zOf = (a, b) => 0.04 + 0.03 * (a.u - b.u), liftOf = (a, b) => a.lift + b.lift;
  const zL = zOf(inL, outL), zR = zOf(inR, outR);
  // the weight off whichever foot is stepping, and onto the right for the wrap
  // (moved over in the moment before the foot comes up and back after it's down: a switch on whether a foot was up
  // threw the hips 8.5 cm sideways in a frame)
  const over = (a, b, e = 0.012) => smooth(a - e, a, p) * (1 - smooth(b, b + e, p));
  const stepping = 0.5 - 0.5 * (over(0.02, 0.07) + over(0.93, 0.98)) + 0.5 * (over(0.07, 0.12) + over(0.88, 0.93));
  const ready = hugReady(p), weight = mixN(stepping, 0.04, ready);
  // the left foot straight up off its spot first, and only clear of the floor does the leg go up round the pole; down,
  // the same backwards, so it lands where it left
  const off = smooth(0, 0.4, wr), out = smooth(0.3, 1, wr);
  setR(P, 'pelvis', (10 * w(0) - 4 * inn) * DEG, 6 * DEG * Math.sin(4 * TAU * p) * inn, 0);
  plant(P, { L: { x: 0.1, z: zL, lift: liftOf(inL, outL) + 0.14 * off, heel: 18 * inn + 50 * off, turn: 12 }, R: { x: -0.1, z: zR, lift: liftOf(inR, outR), heel: 18 * inn, turn: 12 } },
    { weight, sink: 0.03 + 0.05 * Math.max(0, w(0)), dz: 0.0 * inn });
  // the left leg up round the pole, the knee high and in across it, the foot pointed behind
  liftLeg(P, 'L', out, [-72, 0, -6], [86, 0, 0], [34, 0, 0]);
  // the roll goes up her a little behind itself, the upper body leant back off the hips that are on the pole
  setR(P, 'spine', (-6 * inn - 9 * w(0.8)) * DEG, 0, 0); setR(P, 'chest', (-4 * inn - 11 * w(1.6)) * DEG, 0, 0);
  setR(P, 'neck', -7 * DEG * w(2.3), 0, 0);
  // the cheek turned out to the room, the chin up through the wrap
  setR(P, 'head', (-6 * w(3.0) - 10 * wr) * DEG, 26 * DEG * inn, 6 * DEG * inn);
  // both hands high on the pole: the arms brought up and in to it; gl/figure-reach.js polePlan closes them round it
  arm(P, 'R', mixN(-30, -150, inn), mixN(20, 6, inn), mixN(-0.16, -0.02, inn), mixN(-40, -38, inn), -10);
  arm(P, 'L', mixN(-30, -138, inn), mixN(-20, -6, inn), mixN(0.16, 0.02, inn), mixN(-40, -52, inn), -10);
  return P;
}
// ── ROUND THE POLE: walks, spins and a climb. Each is posed as if she stood still with the pole on her right (or in
// front, climbing) and then the whole of her is turned about the pole's own axis (roundPole), so she goes round it.
// A foot on the floor is put where it landed in the room and given to plant in the turned frame, so it doesn't slide
// as she goes round; a spin or a climb leaves the floor, and the clip's `air` (ACTOR_CLIPS face) says how high her
// soles are, since the room stands every figure on its lowest sole. Every one starts and ends where poleHold stands,
// facing the pole, so it blends in and out like the others.
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const POLE_AXIS = [0, 0.25];   // actor-pole.js POLE, x and z (it isn't imported here: that file imports figure.js only)
const r3x = (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; };
const r3y = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
const r3z = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
const m3 = (a, b) => { const o = new Array(9); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]; return o; };
// The whole pose turned by `a` (radians, toward her left) about the pole: the hips' turn taken in the room, outside
// whatever tilt the clip gave them (fk's local order is Rz·Rx·Ry, so adding to y alone would turn her under the tilt).
function roundPole(P, a) {
  if (!a) return P;
  const i = B.pelvis * 3, R = m3(r3y(a), m3(r3z(P.r[i + 2]), m3(r3x(P.r[i]), r3y(P.r[i + 1]))));
  P.r[i] = Math.asin(clamp(R[7], -1, 1)); P.r[i + 1] = Math.atan2(-R[6], R[8]); P.r[i + 2] = Math.atan2(-R[1], R[4]);
  // (the hips turn about their own joint, which is the root plus the pelvis's rest offset)
  const o = BONES[B.pelvis][2], dx = P.root[0] + o[0] - POLE_AXIS[0], dz = P.root[2] + o[2] - POLE_AXIS[1], c = Math.cos(a), s = Math.sin(a);
  P.root[0] = POLE_AXIS[0] + c * dx + s * dz - o[0]; P.root[2] = POLE_AXIS[1] - s * dx + c * dz - o[2];
  return P;
}
// A point (x, z) at angle `a` round the pole seen from a frame turned by `f`: the inverse of roundPole's turn.
const aroundPt = (x, z, a) => { const dx = x - POLE_AXIS[0], dz = z - POLE_AXIS[1], c = Math.cos(a), s = Math.sin(a); return [POLE_AXIS[0] + c * dx + s * dz, POLE_AXIS[1] - s * dx + c * dz]; };
// Walking round with the pole on her right: `ang(p)` is how far round she is (negative: forward, to her right of
// the room's view), steps of `n` over [t0, t1] of the clip, the left foot first. Where each foot is (its angle round
// the pole) is held between its steps and swung through each step, so a planted foot stays put in the room.
function poleSteps(p, ang, t0, t1, n) {
  const d = (t1 - t0) / n, out = { L: { a: 0, lift: 0 }, R: { a: 0, lift: 0 }, w: 0.5 };
  // each foot's steps: from where it was to a little ahead of where the body will be at the end of the next one
  for (const [s, first] of [['L', 0], ['R', 1]]) {
    let a = ang(t0);
    for (let k = first; k < n; k += 2) {
      const s0 = t0 + k * d, s1 = s0 + d, to = ang(k + 2 >= n ? t1 : Math.min(t1, s1 + 0.5 * d));   // (each foot's last step to where she ends)
      if (p >= s1) { a = to; continue; }
      if (p > s0) { const u = smooth(s0, s1, p); a += (to - a) * u; out[s].lift = 0.06 * Math.sqrt(Math.sin(Math.PI * (p - s0) / d)); }
      break;
    }
    out[s].a = a;
  }
  // the weight on the foot that isn't stepping
  const k = Math.floor((p - t0) / d);
  if (p > t0 && p < t1) { const u = (p - t0) / d - k, onR = k % 2 === 0; out.w = mixN(0.5, onR ? 0.1 : 0.9, Math.sin(Math.PI * clamp01(u)) ** 0.5); }
  return out;
}
// Her feet for a walk round the pole in the frame turned by `f`: the left on the outside, the right by the pole,
// both pointing round it (her own +x with the pole on her right).
function roundFeet(st, f, rin = 0.3, rout = 0.54) {
  const foot = (s, r, a, lift) => {
    const [x, z] = aroundPt(0, POLE_AXIS[1] - r, a - f), h = 90 + (a - f) / DEG;
    return { x, z, lift, ball: true, heel: 12 + 260 * lift, turn: s === 'L' ? h : -h };
  };
  return { L: foot('L', rout, st.L.a, st.L.lift), R: foot('R', rin, st.R.a, st.R.lift) };
}
// Turning between facing the pole (poleHold's feet) and side on to it (`side`, roundFeet's) by `k`: two steps, the
// left foot first and then the right, each lifted as it goes and the weight on the other one, so neither glides.
const HOME_FEET = { L: { x: 0.1, z: 0.02, ball: true, heel: 14, turn: 10 }, R: { x: -0.1, z: 0.02, ball: true, heel: 14, turn: 10 } };
function turnFeet(side, k) {
  const one = (s, u) => { const a = HOME_FEET[s], b = side[s]; return { x: mixN(a.x, b.x, u), z: mixN(a.z, b.z, u), ball: true, heel: mixN(a.heel, b.heel, u) + 30 * Math.sin(Math.PI * u), turn: mixN(a.turn, b.turn, u), lift: 0.06 * Math.sqrt(Math.sin(Math.PI * u)) }; };
  const uL = smooth(0.05, 0.45, k), uR = smooth(0.55, 0.95, k);
  // (the share on the left: off it while it steps, onto it while the right does)
  const w = 0.5 - 0.42 * Math.sin(Math.PI * smooth(0, 0.5, k)) + 0.42 * Math.sin(Math.PI * smooth(0.5, 1, k));
  return { L: one('L', uL), R: one('R', uR), w };
}
// the pole on her right: turned a quarter to her left, the right hand up the pole, the left out to the room
function sideOn(P, k, s) {
  setR(P, 'pelvis', 0, (Math.PI / 2) * k, 0);
  // (straight up the pole's side of her, so the arm comes to it from below and never crosses it)
  arm(P, 'R', mixN(-30, -12, k), 0, mixN(-0.16, -2.7, k), mixN(-40, -14, k), -10);
  arm(P, 'L', mixN(-30, -50 - 25 * s, k), -10, mixN(0.16, 0.9 + 0.35 * s, k), mixN(-40, -24, k), -6, 10 * s * k);
}
// Sixteen beats round the pole: she turns side on to it with her right hand high on it, and walks a slow full circle
// a step every two beats, up on the balls of her feet, the hips swinging out away from the pole on each step and the
// head turned out to the room; then she turns to face it again.
const walkTurn = (p) => smooth(0.01, 0.095, p) * (1 - smooth(0.905, 0.99, p));
const walkAng = (p) => -TAU * smooth(0.1, 0.9, p);
function poleWalkPose(p) {
  const P = stance(p, false), k = walkTurn(p), s = Math.sin(8 * TAU * p), f = walkAng(p);
  sideOn(P, k, s);
  // the hips swung out on each step, set before the legs are solved to the floor or the feet would swing with them
  setR(P, 'pelvis', -4 * DEG * k, 0, 7 * DEG * s * k);
  const st = poleSteps(p, walkAng, 0.1, 0.9, 8);
  // facing the pole either side of the walk: the feet as poleHold stands them, turned round with her
  const feet = k < 1 ? null : roundFeet(st, f);
  if (feet) plant(P, feet, { weight: st.w, shift: 1, sink: 0.02 });
  else {
    const t = turnFeet(roundFeet(st, f), k);
    plant(P, t, { weight: t.w, shift: 1, sink: 0.02 });
  }
  setR(P, 'spine', -4 * DEG * k, 0, -4 * DEG * s * k); setR(P, 'chest', -5 * DEG * k, 8 * DEG * k, 0);
  setR(P, 'neck', 0, 12 * DEG * k, 0); setR(P, 'head', (-4 - 3 * s) * DEG * k, 22 * DEG * k, 4 * DEG * s * k);
  return roundPole(P, f);
}
// A SPIN: a walk-up of four steps round the pole, then the inside hand high on it and the outside arm out, a swing off
// the floor and round in the air, and down onto the feet, which walk back to face the pole. `kind` says what the legs
// do in the air: 'fireman' (the knees together and up in front, leant out off the arms) or 'chair' (sat in the air,
// the thighs level and the shins hanging, the back upright, round more times).
const SPIN = {
  fireman: { turns: 1.25, high: 0.42, thigh: [-78, 0, 0], shin: [96, 0, 0], foot: [36, 0, 0], lean: -14, spine: 6 },
  chair: { turns: 2, high: 0.5, thigh: [-92, 0, 0], shin: [92, 0, 0], foot: [30, 0, 0], lean: -4, spine: -6 },
};
// the beats of a spin: walk up, swing, fly, land, walk back to face it
const spinAir = (p) => smooth(0.3, 0.38, p) * (1 - smooth(0.66, 0.76, p));
function spinAng(p, sp) {
  const walk = -0.5 * Math.PI * smooth(0.1, 0.28, p), fly = -TAU * sp.turns * smooth(0.3, 0.7, p);
  const back = -(TAU * Math.ceil(sp.turns + 0.25) - 0.5 * Math.PI - TAU * sp.turns) * smooth(0.76, 0.9, p);
  return walk + fly + back;
}
function spinPose(p, sp) {
  const P = stance(p, false), air = spinAir(p), k = smooth(0.01, 0.1, p) * (1 - smooth(0.9, 0.99, p)), f = spinAng(p, sp);
  const ang = (q) => spinAng(q, sp);
  sideOn(P, k, 0);
  // the hand right over her head in the air, on the pole she hangs in to
  if (air > 0) setR(P, 'uarmR', 0, 0, 0.3 * air);
  // on the floor either side of the flight, stepping round as the walk does; held still under her while she's up
  const st = p < 0.5 ? poleSteps(p, ang, 0.1, 0.28, 4) : poleSteps(p, ang, 0.76, 0.9, 4);
  // off the floor her feet go round with her (left where they were, plant would pull the hips back to them)
  if (p > 0.28 && p < 0.76) st.L.a = st.R.a = f;
  // (in the air she hangs in closer, off the arm, than she walks)
  const feet = roundFeet(st, f, mixN(0.3, 0.26, air), mixN(0.54, 0.5, air));
  let w = st.w;
  if (k < 1) { const t = turnFeet(feet, k); feet.L = t.L; feet.R = t.R; w = t.w; }
  plant(P, feet, { weight: w, shift: 1, sink: 0.02 + 0.08 * smooth(0.24, 0.3, p) * (1 - smooth(0.3, 0.36, p)) + 0.07 * smooth(0.7, 0.76, p) * (1 - smooth(0.76, 0.84, p)) });
  // up off the floor: both legs into the shape, the hips up with them (the room's own drop and the clip's air put
  // her soles where `air` says), the body leant out off the arms
  liftLeg(P, 'L', air, sp.thigh, sp.shin, sp.foot); liftLeg(P, 'R', air, [sp.thigh[0] + 6, 0, 0], sp.shin, sp.foot);
  P.root[1] += 0.3 * air;
  setR(P, 'pelvis', 0, 0, sp.lean * DEG * air);
  setR(P, 'spine', sp.spine * DEG * air, 0, 6 * DEG * air); setR(P, 'chest', -6 * DEG * air, 0, 4 * DEG * air);
    // the outside arm swung out to the room through the spin, high and long
  if (air > 0) { const h = Math.sin(Math.PI * air / 2); arm(P, 'L', mixN(-50, -100, h), -10, mixN(0.9, 1.3, h), mixN(-24, -10, h), -6, 12 * h); }
  setR(P, 'neck', 0, 10 * DEG * k * (1 - air), 0); setR(P, 'head', -8 * DEG * air, 20 * DEG * k * (1 - air), -10 * DEG * air);
  // she hangs off her hand: in the air the body is moved across till the right hand is at the pole (its wrist a
  // hand's breadth short, where the palm closes round it; gl/figure-reach.js polePlan does the closing)
  if (air > 0) {
    const W = fk(P), h = W[B.handR], dx = POLE_AXIS[0] - h[12], dz = POLE_AXIS[1] - h[14], d = Math.hypot(dx, dz) || 1, g = Math.max(0, d - 0.05) / d;
    P.root[0] += dx * g * air; P.root[2] += dz * g * air;
  }
  return roundPole(P, f);
}
const poleSpinPose = (p) => spinPose(p, SPIN.fireman);
const poleChairPose = (p) => spinPose(p, SPIN.chair);
const spinAirOf = (sp) => (p) => sp.high * spinAir(p) * (0.75 + 0.25 * Math.cos(Math.PI * smooth(0.38, 0.66, p)));
// A CLIMB: both hands high on the pole, a jump and the legs round it, the knees gripping either side and the ankles
// crossed behind it; up there she lets the top hand go and leans back off it into an arch, the free arm out behind
// her, and then slides down round it in a slow spiral, once round to her feet.
const climbUp = (p) => smooth(0.12, 0.26, p) * (1 - smooth(0.74, 0.88, p));
const climbArch = (p) => smooth(0.34, 0.46, p) * (1 - smooth(0.58, 0.68, p));
// (the whole turn is made in the air: turned on the floor, her feet would skid round with her)
const climbAng = (p) => -TAU * smooth(0.5, 0.82, p);
const climbHigh = (p) => 0.7 * smooth(0.14, 0.3, p) * (1 - smooth(0.6, 0.86, p));
function poleClimbPose(p) {
  const P = stance(p, false), up = climbUp(p), ar = climbArch(p), f = climbAng(p);
  // the bob down before the jump, and the landing
  const crouch = bump(p, 0.1, 0.025) + bump(p, 0.88, 0.025);
  plant(P, { L: { x: 0.1, z: 0.04, ball: true, heel: 16, turn: 10 }, R: { x: -0.1, z: 0.04, ball: true, heel: 16, turn: 10 } }, { weight: 0.5, shift: 1, sink: 0.02 + 0.12 * crouch });
  // in the air: the hips in close to the pole, the knees either side of it and the shins round behind it
  liftLeg(P, 'L', up, [-64, 0, 4], [104, 0, 0], [40, 0, 0]);
  liftLeg(P, 'R', up, [-60, 0, -4], [100, 0, 0], [40, 0, 0]);
  P.root[1] += 0.25 * up; P.root[2] += 0.08 * up;
  // the arch: the hips held by the knees, the body laid back off them, the top hand let go and the arm out behind
  setR(P, 'pelvis', 8 * DEG * up - 20 * DEG * ar, 0, 0);
  setR(P, 'spine', (-6 * up - 22 * ar) * DEG, 0, 0); setR(P, 'chest', (-4 * up - 20 * ar) * DEG, 0, 0);
  setR(P, 'neck', -18 * DEG * ar, 0, 0); setR(P, 'head', (-8 * up - 20 * ar) * DEG, 10 * DEG * (1 - ar) * up, 0);
  // (the hand stays where it holds the pole as she lies back: the arm comes forward of her as far as she arches)
  arm(P, 'R', mixN(-150, -168, up) + 62 * ar, 6, mixN(-0.04, -0.02, up), mixN(-38, -20, up), -10);
  arm(P, 'L', mixN(-138, -130, up) - 50 * ar, -6, 0.02 + 0.5 * ar, mixN(-52, -40, up) + 20 * ar, -10);
  return roundPole(P, f);
}

// AN INVERT: up the pole as the climb goes, then over backwards and round till she hangs head down with her chest to
// the pole, the legs opened up it in a V and scissoring, one hand let go and out; a turn round the pole while she's
// over, back up the right way, and down it to her feet. She tips over her hips, about her own joint: back and turning
// at once (a half turn about her length with a half turn back about her hips is a half turn about her front, so she
// ends facing the pole, upside down, as a dancer does). Back first, and the turn about her length after.
const invUp = (p) => smooth(0.1, 0.24, p) * (1 - smooth(0.76, 0.9, p));
const invOver = (p) => smooth(0.26, 0.42, p) * (1 - smooth(0.62, 0.76, p));
const invAng = (p) => -TAU * smooth(0.3, 0.74, p);
// how high her hips are off the stage: up the pole, and over, lower than the climb's (her head is under them)
const invHips = (p) => 0.93 + 0.62 * smooth(0.12, 0.26, p) * (1 - smooth(0.76, 0.9, p)) - 0.12 * invOver(p);
function tipOver(P, u) {
  if (!u) return P;
  const i = B.pelvis * 3, R = m3(m3(r3y(Math.PI * smooth(0.35, 1, u)), r3x(-Math.PI * u)), m3(r3z(P.r[i + 2]), m3(r3x(P.r[i]), r3y(P.r[i + 1]))));
  P.r[i] = Math.asin(clamp(R[7], -1, 1)); P.r[i + 1] = Math.atan2(-R[6], R[8]); P.r[i + 2] = Math.atan2(-R[1], R[4]);
  return P;
}
function poleInvertPose(p) {
  const P = stance(p, false), up = invUp(p), ov = invOver(p), f = invAng(p);
  const crouch = bump(p, 0.08, 0.025) + bump(p, 0.92, 0.025);
  plant(P, { L: { x: 0.1, z: 0.04, ball: true, heel: 16, turn: 10 }, R: { x: -0.1, z: 0.04, ball: true, heel: 16, turn: 10 } }, { weight: 0.5, shift: 1, sink: 0.02 + 0.12 * crouch });
  // the climb's grip, and over, the V: straight legs opened up the pole either side of it, scissoring slowly
  const sc = Math.sin(2 * TAU * p) * ov, grip = 1 - ov;
  liftLeg(P, 'L', up, [mixN(-64, -16 + 8 * sc, ov), 0, 4 * grip + 34 * ov], [mixN(104, 4, ov), 0, 0], [mixN(40, 46, ov), 0, 0]);
  liftLeg(P, 'R', up, [mixN(-60, -16 - 8 * sc, ov), 0, -4 * grip - 34 * ov], [mixN(100, 4, ov), 0, 0], [mixN(40, 46, ov), 0, 0]);
  P.root[2] += 0.1 * up;
  // over: the chest to the pole, the back a little arched, the head back to look out under her arm
  setR(P, 'spine', (-6 * up + 4 * ov) * DEG, 0, 0); setR(P, 'chest', (-4 * up + 6 * ov) * DEG, 0, 0);
  setR(P, 'neck', -14 * DEG * ov, 0, 0); setR(P, 'head', (-8 * up - 16 * ov) * DEG, 12 * DEG * ov, 0);
  // the hands over her head on the pole (under her, over), the left let go through the middle and held out
  const free = smooth(0.44, 0.5, p) * (1 - smooth(0.58, 0.62, p));
  // (halfway over, lying back, the arms come forward of her to stay on the pole)
  const mid = Math.sin(Math.PI * ov);
  arm(P, 'R', mixN(-150, -168, up) + 80 * mid, 6, -0.04, mixN(-38, -20, up) - 20 * mid, -10);
  arm(P, 'L', mixN(-138, -160, up) + 80 * mid + 40 * free, -6, 0.02 + 1.2 * free, mixN(-52, -24, up) + 14 * free, -6, 10 * free);
  tipOver(P, ov);
  // over the top she goes round the pole's side of her hips, not out away from it
  P.root[2] += 0.12 * Math.sin(Math.PI * ov);
  return roundPole(P, f);
}
// The invert's `air`: how high her lowest sole is, worked out from the pose, since upside down that's her feet up the
// pole and not under her. The soles are a few centimetres past the lowest foot joint.
function invertAir(p) {
  if (!(invUp(p) > 0)) return 0;
  const P = poleInvertPose(p), W = fk(P), hip = W[B.pelvis][13];
  let low = Infinity;
  for (const b of ['footL', 'footR', 'toeL', 'toeR']) low = Math.min(low, W[B[b]][13]);
  return Math.max(0, invHips(p) - (hip - (low - 0.04)));
}

// What each pole clip means to have against the pole, by phase ({ part: 0..1 }, actor-pole.js POLE_PARTS): those are
// brought in till they press it. Anything else is only kept off it.
// (David, 2026-12-06: more of her on the pole. The pole's own clips press harder and longer, and the dances she does at
// the pole that aren't its own (a body roll, an arch, a drop) use it too: the hips, the back or the chest along it. A
// clip played on the open floor has no pole, and none of this applies.)
const pulse = (x) => 0.5 - 0.5 * Math.cos(x);
const POLE_TOUCH = {
  poleHug: (p) => { const inn = hugIn(p), wr = hugWrap(p); return { hips: 0.9 * inn, waist: 0.5 * inn, chest: 0.75 * inn * (1 - 0.25 * wr), legL: wr, legR: 0.3 * inn }; },
  // the hips going round the pole ride against it on every pass, the waist after them
  poleHold: (p) => { const s = pulse(4 * TAU * p); return { hips: 0.35 + 0.55 * s, waist: 0.35 * s, legL: 0.25 * s }; },
  // the right leg hooked round it the whole time, the back of the knee on it, and the hip in against it
  poleLean: (p) => ({ legR: 1, hips: 0.55 + 0.2 * pulse(2 * TAU * p), waist: 0.3 }),
  // the knees either side of it and the chest to it all the way down the slide, the hips to it at the bottom
  poleSlide: (p) => { const k = pulse(TAU * p); return { chest: 0.4 + 0.35 * k, waist: 0.3 * k, hips: 0.5 * k, legL: 0.3 + 0.45 * k, legR: 0.3 + 0.45 * k }; },
  // the standing leg against it through the kick, the hips back on it either side
  // walking round it, the hip by it swinging in on every step
  poleWalk: (p) => ({ hips: 0.3 * walkTurn(p) * pulse(8 * TAU * p) }),
  // spinning, the inside hip and leg along it; the chair's legs are out in front of it, so only the hip
  poleSpin: (p) => ({ hips: 0.5 * spinAir(p), legR: 0.6 * spinAir(p) }),
  poleChair: (p) => ({ hips: 0.4 * spinAir(p) }),
  // the knees and the insides of the legs gripping it, the hips in to it
  poleClimb: (p) => { const u = climbUp(p), g = smooth(0.2, 0.3, p) * (1 - smooth(0.66, 0.78, p)); return { legL: g, legR: g, hips: 0.6 * u, waist: 0.3 * u * (1 - climbArch(p)) }; },
  // the hips to it going up and down, and over, the chest to it (the legs only kept off it: the V opens either side)
  poleInvert: (p) => { const u = invUp(p), o = invOver(p); return { hips: 0.5 * u * (1 - o), chest: 0.6 * o }; },
  poleKick: (p) => { const off = smooth(0.2, 0.36, p) * (1 - smooth(0.48, 0.62, p)); return { hips: 0.65 * (1 - off), waist: 0.3 * (1 - off), legR: 0.5 }; },
  // the roll goes up her against it: the hips and then the waist, each as the wave passes (the chest is kept off: pressed, the roll took it through)
  bodyRoll: (p) => { const w = (ph) => pulse(4 * TAU * p - ph); return { hips: 0.3 + 0.3 * w(0), waist: 0.25 * w(0.8) }; },
  // her back to it as she arches off it, the hips held to it
  backArch: () => ({ hips: 0.7, waist: 0.4 }),
  // down it with the hips on it and the knees open round it
  dropLow: (p) => { const d = smooth(0, 0.42, p) * (1 - smooth(0.56, 0.96, p)); return { hips: 0.4 + 0.35 * d, legL: 0.4 * d, legR: 0.4 * d }; },
  squeeze: () => ({ chest: 0.4, hips: 0.3 }),
  wiggle: () => ({ hips: 0.8 }),
  dance: (p) => ({ hips: 0.25 + 0.3 * pulse(4 * TAU * p) }),
};

// A wide, dominant stance (the In Between's attendant as he prints himself in): feet planted well apart and turned
// out, the knees a touch bent, the chest up and the head a little forward, the arms held off the body with the hands
// open, and a slow breath through all of it.
// A T-POSE (the podium's preview of you, room-podium.js): feet a little apart, the arms straight out level with the
// palms down, so every part of the body shows. A slow breath so it isn't a statue.
function tposePose(p) {
  const P = stance(p), br = 0.02 * Math.sin(TAU * p);
  setR(P, 'uarmL', 0, 0, 1.5 + br); setR(P, 'uarmR', 0, 0, -1.5 - br);
  setR(P, 'thighL', 0, 0, 0.06); setR(P, 'thighR', 0, 0, -0.06);
  return P;
}
function dominantPose(p) {
  const P = stance(p, false), br = Math.sin(TAU * p);
  plant(P, { L: { x: 0.25, z: 0.03, turn: 20 }, R: { x: -0.25, z: -0.01, turn: 18 } }, { weight: 0.5, sink: 0.05 + 0.006 * br });
  arm(P, 'R', -8 + 2 * br, 12, -0.34, -24, -12); arm(P, 'L', -8 + 2 * br, -12, 0.34, -24, -12);
  setR(P, 'chest', (-6 + 1.5 * br) * DEG, 0, 0); setR(P, 'neck', 8 * DEG, 0, 0); setR(P, 'head', 4 * DEG, 0, 0);
  return P;
}
// Talking with his hands, the In Between's attendant (freelook-view.js arrivalClip): talk's arms, chest and head over
// the dominant stance's planted wide legs, so he never closes his feet to speak. Not named '...Wide': room-people.js
// widen() would hand that to every seated man.
// Each arm is driven in overlapping layers (David, 2026-11-30: better articulated, more nuance): the shoulder carries
// the beat, the elbow takes it a little later and further, the wrist later still and loose, so a gesture rolls out
// down the arm and follows through instead of the whole arm moving as one. The forearm turns the palm up as a point
// is offered and back down as it's let go, and the two hands answer each other off the beat.
function talkPlantedPose(p) {
  const P = dominantPose(p), T = talkPose(p);
  for (const b of ['chest', 'neck', 'head']) { const i = B[b] * 3; for (let k = 0; k < 3; k++) P.r[i + k] = T.r[i + k]; }
  // the beats he lands, and the same beats a little later down the arm
  const beatAt = (q) => bump(q, 0.16, 0.055) + 0.8 * bump(q, 0.47, 0.05) + bump(q, 0.78, 0.065);
  const sh = beatAt(p), el = beatAt(p - 0.035), wr = beatAt(p - 0.07), tail = beatAt(p - 0.11);
  const g = Math.sin(TAU * p), g2 = Math.sin(2 * TAU * p + 0.7);
  // right: the talking hand, opening out toward you on each beat
  arm(P, 'R', -18 - 12 * sh + 3 * g, 16 + 6 * el, -0.3 - 0.1 * sh, -62 - 22 * el + 8 * g2, -10 + 22 * wr - 12 * tail, -6 - 16 * wr);
  setR(P, 'farmR', 0, (-25 + 45 * el) * DEG, 0);   // the palm turned up as the point is offered
  // left: lower and slower, answering half a beat behind
  const two = bump(p, 0.58, 0.09), two2 = bump(p, 0.62, 0.1);
  arm(P, 'L', -10 - 8 * two + 2 * g, -12 - 4 * two2, 0.3 + 0.06 * two, -34 - 30 * two2 - 4 * Math.sin(3 * TAU * p + 1.1), -8 + 14 * bump(p, 0.66, 0.08), 8 * two2);
  setR(P, 'farmL', 0, (15 - 30 * two2) * DEG, 0);
  return P;
}
// Showing you the podium (the In Between's attendant, freelook-view.js arrivalPoint): the dominant stance held wide
// throughout, the right arm lifted slowly out to the side and swept round in a wide arc until it ends pointing at the
// display, held there, then lowered back to his side. Played once over its whole length.
function presentWidePose(p) {
  // AN OPEN-HANDED "THIS WAY" (David, 2026-11-30: improve the gesture toward the display). A host's invitation, not
  // a point: the hand comes up from his side palm-in, the elbow leading, opens and rolls palm-up as the forearm
  // carries it out toward the display, offers it there with two small easy beckons of the wrist ("after you"), then
  // the elbow folds first and the arm settles back to his side with a little overshoot. The left hand opens a touch
  // in sympathy. The torso stays square, so the eyes on his chest and head don't swing.
  const P = dominantPose(p);
  const lerp = (a, b, t) => a + (b - a) * t;
  const up = smooth(0.03, 0.26, p), out = smooth(0.2, 0.46, p), down = smooth(0.74, 0.95, p), on = 1 - down;
  // the upper arm: lifted forward and a little out, then carried round toward the display
  const pitch = lerp(lerp(lerp(-8, -38, up), -62, out), -8, down);
  const yaw = lerp(lerp(12, 22, up), 4, out) + 8 * down;
  const abd = lerp(lerp(lerp(-0.34, -0.55, up), -0.42, out), -0.34, down);
  // the elbow leads: bent in as the hand rises, opening as it goes out, folding first on the way back
  const fold = smooth(0.72, 0.84, p) * (1 - smooth(0.86, 0.98, p));
  const elbow = lerp(lerp(lerp(-24, -78, up), -22, out), -24, down) - 40 * fold;
  // the wrist trails, then the beckons while it's offered, then a small settle once home
  const offer = smooth(0.44, 0.52, p) * on;
  const beck = (bump(p, 0.58, 0.035) + 0.8 * bump(p, 0.66, 0.035)) * offer;
  const home = Math.sin(Math.max(0, Math.min(1, (p - 0.93) / 0.07)) * Math.PI);
  const wrist = lerp(lerp(-14 - 16 * up * (1 - out), 10, out), -10, down) - 22 * beck + 5 * home;
  arm(P, 'R', pitch, yaw, abd, elbow, wrist, lerp(-4, -14, offer) + 6 * beck);
  // the forearm rolls the palm from facing him to facing up and open toward the display
  setR(P, 'farmR', 0, lerp(lerp(25 * up, -60, out), 0, down) * DEG, 0);
  // the left hand opens out from his side a little, in sympathy, and back
  const sym = smooth(0.3, 0.5, p) * on;
  arm(P, 'L', -8 - 6 * sym, -12 - 6 * sym, 0.34 + 0.08 * sym, -24 - 10 * sym, -12 + 8 * sym, 6 * sym);
  return P;
}
// A machine at rest (flags.figure.manner 'machine', the In Between's attendant): squared up, feet planted wide and
// straight, the weight dead between them, the back straight and the arms hanging a little off the body with the claws
// loose. Nothing a person does to pass the time; only a slow settle, and in `machineLook` the chest turns a little to
// follow what the eyes are doing.
function machinePose(p) {
  const P = stance(p, false), br = Math.sin(TAU * p);
  plant(P, { L: { x: 0.27, z: 0.01, turn: 9 }, R: { x: -0.27, z: 0.01, turn: 9 } }, { weight: 0.5, sink: 0.045 + 0.004 * br });
  arm(P, 'R', -4, 6, -0.2, -14 - 2 * br, -6); arm(P, 'L', -4, -6, 0.2, -14 - 2 * br, -6);
  setR(P, 'chest', 0, 0, 0); setR(P, 'neck', 6 * DEG, 0, 0);
  return P;
}
function machineLookPose(p) {
  const P = machinePose(p), k = Math.sin(TAU * p);
  setR(P, 'chest', 0, 9 * DEG * k, 0); setR(P, 'neck', 6 * DEG, 6 * DEG * k, 0);
  return P;
}
function guardPose(p) {
  const P = stance(p, false), look = Math.sin(TAU * p);
  plant(P, { L: { x: 0.16, z: 0.04, turn: 12 }, R: { x: -0.15, z: -0.02, turn: 10 } }, { weight: 0.5, sink: 0.015 });
  arm(P, 'R', -6, 70, -0.2, -50, -8); arm(P, 'L', -6, -70, 0.2, -50, -8);
  setR(P, 'chest', -3 * DEG, 0, 0);
  setR(P, 'neck', 0, 10 * DEG * look, 0); setR(P, 'head', 0, 20 * DEG * look, 0);
  return P;
}
// On the door: hands clasped low in front, the weight moved from foot to foot, a slow look right across the room
// that stops at each end before it comes back.
function guardScanPose(p) {
  const P = stance(p, false), k = held(p, 0.04, 0.84), s = Math.sin(TAU * p), look = Math.sign(s) * Math.pow(Math.abs(s), 0.45);
  plant(P, { L: { x: 0.17, z: 0.03, turn: 12 }, R: { x: -0.16, z: -0.02, turn: 10 } }, { weight: 0.5 + 0.12 * Math.sin(TAU * p + 1), sink: 0.012 });
  armTo(P, 'L', 'hangL', 'claspL', k); armTo(P, 'R', 'hangR', 'claspR', k);
  setR(P, 'chest', -2 * DEG, 6 * DEG * look, 0);
  setR(P, 'neck', 0, 12 * DEG * look, 0); setR(P, 'head', 2 * DEG, 26 * DEG * look, 0);
  return P;
}
// A hand up to the earpiece to listen, the head tipped to it and the eyes down, then the arms folded again.
function guardEarPose(p) {
  const P = stance(p, false), k = held(p, 0.15, 0.5), r = 1 - k;
  plant(P, { L: { x: 0.16, z: 0.04, turn: 12 }, R: { x: -0.15, z: -0.02, turn: 10 } }, { weight: 0.55, sink: 0.015 });
  arm(P, 'L', -6, -70, 0.2, -50, -8);
  // (the ear is half way from the collar to the back of the neck, ARM_AT's collarR and neckR)
  const G = [-6, 70, -0.2, -50, -8, 0], E = ARM_AT.collarR.map((v, i) => v + (ARM_AT.neckR[i] - v) * 0.55);
  // (the elbow goes out and the forearm turns first, so the hand comes up beside the face, not across it)
  const A = G.map((v, i) => v + (E[i] - v) * (i === 1 || i === 2 ? Math.sqrt(k) : k * k * (3 - 2 * k)));
  arm(P, 'R', A[0], A[1], A[2], A[3], A[4], A[5]);
  setR(P, 'chest', -3 * DEG, 0, 0);
  setR(P, 'neck', 4 * DEG * k, 0, -5 * DEG * k); setR(P, 'head', 10 * DEG * k, -8 * DEG * k, -10 * DEG * k);
  return P;
}
// Behind a counter with nobody to serve: squaring things on it, a hand at a time, then looking up at the door.
function tidyPose(p) {
  const P = stance(p), k = held(p, 0.08, 0.7), a = Math.sin(3 * TAU * p), b = Math.sin(3 * TAU * p + 2);
  setR(P, 'spine', 12 * DEG * k, 0, 0); setR(P, 'chest', 6 * DEG * k, 4 * DEG * a * k, 0);
  arm(P, 'R', -14 * k - 8 * a * k, 30, -0.1, -80 * k - 12 * a * k, -10 * k);
  arm(P, 'L', -14 * k - 8 * b * k, -30, 0.1, -80 * k - 12 * b * k, -10 * k);
  setR(P, 'head', (24 * k - 10 * (1 - k)) * DEG, 6 * DEG * a * k, 0);
  return P;
}

// ── In the stands: the fans' clips (gl/fan-vat.js bakes them). ──
// An arm solved to put the middle of its palm at `to`, given in the chest bone's own frame (metres:
// +x the figure's left, +y up the spine, +z ahead), so a target rides the lean of whatever body it's
// on. Coordinate descent on the shoulder's flexion, twist and abduction and the elbow, from a hanging
// arm, with a little pull back toward that arm so the elbow stays down and out. `base` names the body
// it's solved on ('stand' or 'sit'); the answer is kept by base, side and target, so a clip solves its
// handful of targets once and every frame after that is a lookup.
const _reach = new Map();
const PALM = [0, -0.085, 0.01];
function palmOf(W, side) {
  const m = W[B['hand' + side]];
  return [m[0] * PALM[0] + m[4] * PALM[1] + m[8] * PALM[2] + m[12], m[1] * PALM[0] + m[5] * PALM[1] + m[9] * PALM[2] + m[13], m[2] * PALM[0] + m[6] * PALM[1] + m[10] * PALM[2] + m[14]];
}
function reach(base, side, to) {
  const key = `${base}${side}${to.map((v) => v.toFixed(3)).join()}`;
  if (_reach.has(key)) return _reach.get(key);
  const body = base === 'sit' ? sitting(4) : stance(0);
  const C = fk(body)[B.chest];
  const T = [0, 1, 2].map((r) => C[r] * to[0] + C[4 + r] * to[1] + C[8 + r] * to[2] + C[12 + r]);
  const s = side === 'L' ? 1 : -1;
  // [flexion, twist, abduction, elbow], radians; the elbow only bends one way
  let v = [-0.3, 0.4 * s, 0.15 * s, -1.2];
  const rest = v.slice();
  const cost = (q) => {
    const P = { r: body.r.slice(), root: body.root.slice() };
    for (const b of ['uarm', 'farm', 'hand']) { const i = B[b + side] * 3; P.r[i] = P.r[i + 1] = P.r[i + 2] = 0; }
    const iu = B['uarm' + side] * 3, ifa = B['farm' + side] * 3;
    P.r[iu] = q[0]; P.r[iu + 1] = q[1]; P.r[iu + 2] = q[2]; P.r[ifa] = Math.min(0, q[3]);
    const p = palmOf(fk(P), side), d = [p[0] - T[0], p[1] - T[1], p[2] - T[2]];
    let e = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
    for (let k = 0; k < 4; k++) e += 2e-4 * (q[k] - rest[k]) ** 2;
    // the elbow out from the body rather than across it
    e += 4e-3 * Math.max(0, -s * q[2]) ** 2;
    return e;
  };
  let best = cost(v);
  for (let step = 0.5; step > 1e-4; step *= 0.6) {
    for (let it = 0; it < 12; it++) {
      let moved = false;
      for (let k = 0; k < 4; k++) for (const d of [step, -step]) {
        const q = v.slice(); q[k] += d;
        const c = cost(q);
        if (c < best) { best = c; v = q; moved = true; }
      }
      if (!moved) break;
    }
  }
  _reach.set(key, v);
  return v;
}
// Set an arm to a solved reach, or part-way between two.
function reachTo(P, base, side, a, b = a, k = 0) {
  const u = reach(base, side, a), w = b === a ? u : reach(base, side, b);
  const q = u.map((x, i) => x + (w[i] - x) * k);
  zeroR(P, 'uarm' + side); zeroR(P, 'farm' + side); zeroR(P, 'hand' + side);
  setR(P, 'uarm' + side, q[0], q[1], q[2]); setR(P, 'farm' + side, Math.min(0, q[3]), 0, 0);
}
const mirrorX = (t) => [-t[0], t[1], t[2]];
// Sat quiet, hands in the lap: the seat every fan's other clips start from.
function fanSitPose(p) {
  const P = sitting(4), s = Math.sin(TAU * p);
  armTo(P, 'L', 'lapL'); armTo(P, 'R', 'lapR');
  setR(P, 'chest', 1.5 * DEG * Math.cos(TAU * p), 0, 0);
  setR(P, 'head', 3 * DEG, 6 * DEG * s, 0);
  return P;
}
// Getting up, `p` 0 sat to 1 stood: the two poses mixed on the joints, so the knees and the arms
// swing round rather than cut through the seat. Played by how far up he is, not by the clock.
function fanRisePose(p) {
  const A = fanSitPose(0), Z = stance(0), k = smooth(0, 1, p), P = newPose();
  armTo(Z, 'L', 'hangL'); armTo(Z, 'R', 'hangR');
  for (let i = 0; i < P.r.length; i++) P.r[i] = A.r[i] + (Z.r[i] - A.r[i]) * k;
  P.root = A.root.map((v, i) => v + (Z.root[i] - v) * k);
  // half-way up he leans forward over his feet, as anybody getting out of a seat does
  setR(P, 'spine', 22 * DEG * Math.sin(Math.PI * k), 0, 0);
  return P;
}
// Clapping: the palms meet in front of the chest twice a cycle and part to a shoulder's width.
const CLAP_IN = [0.025, 0.06, 0.3], CLAP_OUT = [0.17, 0.1, 0.27];
const SIT_CLAP_IN = [0.025, -0.02, 0.3], SIT_CLAP_OUT = [0.16, 0.02, 0.27];
function clapArms(P, base, p, inn, out) {
  // shut fast and open slower, so the beat is on the meeting
  const c = Math.pow(0.5 + 0.5 * Math.cos(2 * TAU * p), 0.6);
  reachTo(P, base, 'L', out, inn, c); reachTo(P, base, 'R', mirrorX(out), mirrorX(inn), c);
}
function fanClapPose(p) {
  const P = stance(p);
  clapArms(P, 'stand', p, CLAP_IN, CLAP_OUT);
  setR(P, 'head', -3 * DEG, 4 * DEG * Math.sin(TAU * p), 0);
  return P;
}
function fanSitClapPose(p) {
  const P = sitting(10);
  clapArms(P, 'sit', p, SIT_CLAP_IN, SIT_CLAP_OUT);
  setR(P, 'head', 0, 4 * DEG * Math.sin(TAU * p), 0);
  return P;
}
// One fist punched up, over and over, the other on the hip.
const FIST_LOW = [-0.24, 0.42, 0.16], FIST_HIGH = [-0.2, 0.86, 0.12];
function fanFistPose(p) {
  const P = stance(p);
  armTo(P, 'L', 'hipL');
  // up hard and down easy, twice a cycle
  const q = (2 * p) % 1, k = q < 0.3 ? smooth(0, 0.3, q) : 1 - smooth(0.3, 1, q);
  reachTo(P, 'stand', 'R', FIST_LOW, FIST_HIGH, k);
  setR(P, 'chest', -4 * DEG * k, 6 * DEG, 0);
  setR(P, 'head', -10 * DEG * k, 0, 0);
  return P;
}
// Shouting through the hands, leant into it.
function fanCupPose(p) {
  const P = stance(p), s = Math.sin(TAU * p);
  armTo(P, 'L', 'cupL'); armTo(P, 'R', 'cupR');
  setR(P, 'spine', (6 + 3 * s) * DEG, 0, 0);
  setR(P, 'head', (-6 - 3 * s) * DEG, 0, 0);
  return P;
}
// A rally towel whirled over the head in the right hand, the left fist going with it.
const TOWEL_C = [-0.14, 0.8, 0.12];
function fanTowelPose(p) {
  const P = stance(p), a = TAU * p, r = 0.16;
  // a few points round the circle, solved once each, and the arm eased between the two either side
  const N = 6, f = p * N, i = Math.floor(f) % N, j = (i + 1) % N;
  const at = (n) => [TOWEL_C[0] + r * Math.cos(TAU * n / N), TOWEL_C[1], TOWEL_C[2] + r * Math.sin(TAU * n / N)];
  reachTo(P, 'stand', 'R', at(i), at(j), f - Math.floor(f));
  reachTo(P, 'stand', 'L', [0.22, 0.5, 0.18], [0.2, 0.62, 0.16], 0.5 + 0.5 * Math.sin(a));
  setR(P, 'head', -6 * DEG, 0, 0);
  return P;
}
// Sat, both hands on top of the head: the other lot have scored.
function fanDespairPose(p) {
  const P = sitting(18), s = Math.sin(TAU * p);
  reachTo(P, 'sit', 'L', [0.07, 0.56, 0.04]); reachTo(P, 'sit', 'R', [-0.07, 0.56, 0.04]);
  setR(P, 'neck', 8 * DEG, 0, 0);
  setR(P, 'head', (10 + 3 * s) * DEG, 8 * DEG * Math.sin(TAU * p * 0.5), 0);
  return P;
}
// Every clip the fans play. `k` clips are played by a value (fanRise by how far up he is), the rest
// loop on the clock. ROOM's own seated clips (sitRest, sitLean, sitFold) are baked beside these.
const FAN_CLIPS = [
  { name: 'fanSit', dur: 9, fn: fanSitPose },
  { name: 'fanRise', dur: 1, fn: fanRisePose, k: true },
  { name: 'fanClap', dur: 0.9, fn: fanClapPose },
  { name: 'fanSitClap', dur: 0.9, fn: fanSitClapPose },
  { name: 'fanFist', dur: 1.4, fn: fanFistPose },
  { name: 'fanCup', dur: 2.2, fn: fanCupPose },
  { name: 'fanTowel', dur: 1.1, fn: fanTowelPose },
  { name: 'fanDespair', dur: 7, fn: fanDespairPose },
];
// A fan clip's pose at `p` as skin matrices, the lowest point of the body not yet dropped to the
// ground (the bake does that, as it does for its own clips). Any clip actorSkinAt knows, too.
export function actorFanSkin(name, p) {
  const c = FAN_CLIPS.find((x) => x.name === name);
  return c ? skinMats(fk(c.fn(c.k ? Math.min(1, Math.max(0, p)) : ((p % 1) + 1) % 1))) : actorSkinAt(name, p);
}

// ── Fighting: an enemy in the street (plugins/streetfoes, windshield.js drawStreetFoes). ──
// The guard: a fighter's stance, left foot forward and turned in, the right back and out, knees bent and the weight a
// little back, fists up, the left out in front and the right by the chin, the chin down and the shoulders turned. It
// rocks, never still. Every attack and the flinch start and end on it, so they blend in and out of the loop.
const GUARD_FEET = { L: { x: 0.11, z: 0.13, turn: 8 }, R: { x: -0.15, z: -0.12, turn: 34 } };
const GUARD_ARM = { L: [-62, -38, 0.24, -104, -6], R: [-48, 44, -0.3, -128, -12] };
function armAt(P, side, a) { arm(P, side, a[0], a[1], a[2], a[3], a[4] ?? -8); }
function armMix(a, b, k) { return a.map((v, i) => v + ((b[i] ?? v) - v) * k); }
function guard(p, { sink = 0.07, weight = 0.42, twist = 0, lean = 0, armL = null, armR = null } = {}) {
  const P = newPose();
  const s1 = Math.sin(TAU * p), s2 = Math.sin(2 * TAU * p + 0.9);
  setR(P, 'pelvis', 2 * DEG, -16 * DEG + twist * 0.4 * DEG, -2 * DEG + 1.2 * DEG * s1);
  plant(P, GUARD_FEET, { weight: weight + 0.05 * s1, sink: sink + 0.01 * s2, dx: 0.006 * s1 });
  setR(P, 'spine', (6 + lean) * DEG, (-6 + twist * 0.5) * DEG, 2 * DEG);
  setR(P, 'chest', (5 + lean * 0.6 + 1.5 * s2) * DEG, (-8 + twist * 0.5) * DEG, 1.5 * DEG * s1);
  setR(P, 'neck', 10 * DEG, 14 * DEG, 0);
  setR(P, 'head', (8 + 1.5 * s2) * DEG, 6 * DEG + 4 * DEG * s1, -3 * DEG);
  armAt(P, 'L', armL || armMix(GUARD_ARM.L, [-66, -36, 0.22, -98], 0.5 + 0.5 * s2));
  armAt(P, 'R', armR || armMix(GUARD_ARM.R, [-52, 46, -0.28, -122], 0.5 + 0.5 * s1));
  return P;
}
// a rise from a to b and a fall from b to c, 0..1..0
const env = (p, a, b, c) => smooth(a, b, p) * (1 - smooth(b, c, p));
// Squaring up, rocking on the balls of the feet: what one does stood waiting for you.
function threatPose(p) { return guard(p); }
// An overhand right: the arm drawn back and the shoulders turned away, then thrown over the top with the whole body
// turning into it and the weight onto the front foot, and back to the guard.
function atkSwingPose(p) {
  const back = env(p, 0.0, 0.28, 0.42), hit = env(p, 0.3, 0.46, 0.85);
  const R = armMix(armMix(GUARD_ARM.R, [-10, 20, -0.95, -96, -10], back), [-96, 64, -0.42, -18, -4], hit);
  return guard(0.1, { twist: -22 * back + 38 * hit, lean: 10 * hit, weight: 0.42 + 0.3 * hit - 0.1 * back, armR: R,
    armL: armMix(GUARD_ARM.L, [-40, -20, 0.36, -118], hit) });
}
// Two jabs off the front hand, the second a little longer, the chin tucked behind the right.
function atkJabPose(p) {
  const j1 = env(p, 0.08, 0.2, 0.36), j2 = env(p, 0.42, 0.56, 0.78);
  const L = armMix(GUARD_ARM.L, [-90, -12, 0.06, -8], Math.max(j1 * 0.85, j2));
  return guard(0.3, { twist: -10 * (j1 + j2), lean: 4 * (j1 + j2), weight: 0.48 + 0.1 * j2, armL: L });
}
// A lunge: down, then everything forward at once off the back foot, both hands grabbing, and back up into the guard.
function atkLungePose(p) {
  const load = env(p, 0.0, 0.25, 0.4), go = env(p, 0.3, 0.48, 0.9);
  const grab = (g) => armMix(g, g === GUARD_ARM.L ? [-84, -20, 0.3, -30] : [-80, 24, -0.32, -36], go);
  return guard(0.6, { sink: 0.07 + 0.08 * load + 0.04 * go, lean: 6 * load + 22 * go, twist: 8 * go,
    weight: 0.42 - 0.15 * load + 0.4 * go, armL: grab(GUARD_ARM.L), armR: grab(GUARD_ARM.R) });
}
// Hit: the head snaps back and away, the shoulders follow, the guard flies open and comes back up.
function hitPose(p) {
  const k = env(p, 0.0, 0.14, 0.9);
  const P = guard(0.45, { lean: -16 * k, twist: 14 * k, weight: 0.42 - 0.22 * k,
    armL: armMix(GUARD_ARM.L, [-30, -10, 0.5, -60], k), armR: armMix(GUARD_ARM.R, [-24, 20, -0.6, -70], k) });
  setR(P, 'neck', -14 * DEG * k, 10 * DEG * k, 0); setR(P, 'head', -18 * DEG * k, 14 * DEG * k, 10 * DEG * k);
  return P;
}
// A baton, overhand: law (bestiary group 'law'). Up behind the head with the left hand out to keep you off, down hard
// across, the weight onto the front foot, and back up into the guard.
function atkBatonPose(p) {
  const up = env(p, 0.0, 0.3, 0.42), down = env(p, 0.34, 0.5, 0.88);
  const R = armMix(armMix(GUARD_ARM.R, [-168, 30, -0.35, -70, 18], up), [-70, 40, -0.2, -12, -30], down);
  return guard(0.2, { twist: -14 * up + 26 * down, lean: -4 * up + 14 * down, weight: 0.4 + 0.3 * down, armR: R,
    armL: armMix(GUARD_ARM.L, [-78, -20, 0.3, -24], up * (1 - down)) });
}
// A claw swipe: what used to be a person (group 'mutant'). Low and hunched, the right arm flung back and raked across
// wide at the end of its reach, the body following it round.
function atkClawPose(p) {
  const back = env(p, 0.0, 0.3, 0.45), rake = env(p, 0.32, 0.5, 0.86);
  const R = armMix(armMix(GUARD_ARM.R, [-30, -40, -1.2, -40, 20], back), [-82, 70, 0.1, -28, -40], rake);
  return guard(0.7, { sink: 0.12, lean: 16 + 10 * rake, twist: -26 * back + 44 * rake, weight: 0.38 + 0.28 * rake, armR: R,
    armL: armMix(GUARD_ARM.L, [-40, -30, 0.5, -60], back + rake * 0.5) });
}
// A maul: both arms up and over, a lunge down onto you, the head driving in, and a shake before it lets go.
function atkMaulPose(p) {
  const rear = env(p, 0.0, 0.28, 0.42), drop = env(p, 0.34, 0.52, 0.92), shake = Math.sin(p * 40) * env(p, 0.5, 0.62, 0.85);
  const arm2 = (g, side) => armMix(armMix(g, [-150, side * 20, side * 0.5, -60], rear), [-96, side * 10, side * 0.12, -70], drop);
  const P = guard(0.4, { sink: 0.1 + 0.08 * drop, lean: -10 * rear + 28 * drop, twist: 6 * shake, weight: 0.4 + 0.25 * drop,
    armL: arm2(GUARD_ARM.L, 1), armR: arm2(GUARD_ARM.R, -1) });
  setR(P, 'neck', 14 * DEG * drop, 8 * DEG * shake, 0); setR(P, 'head', 12 * DEG * drop, 10 * DEG * shake, 0);
  return P;
}
// The guard by stance (plugins/weapon `fight`): berserk and aggressive lean in, weight forward, hands out and moving,
// bouncing; cautious and pacifist sit back on the rear foot, chin buried, both fists up by the face.
function threatAggPose(p) {
  const s1 = Math.sin(TAU * p), s2 = Math.sin(2 * TAU * p);
  return guard(p, { lean: 9 + 2 * s2, weight: 0.56 + 0.05 * s1, sink: 0.08 + 0.015 * Math.abs(s2), twist: 4 * s1,
    armL: armMix(GUARD_ARM.L, [-80, -30, 0.2, -80], 0.6 + 0.3 * s2), armR: armMix(GUARD_ARM.R, [-60, 40, -0.28, -110], 0.5 + 0.4 * s1) });
}
function threatCautPose(p) {
  const s1 = Math.sin(TAU * p);
  const P = guard(p, { lean: -2, weight: 0.28 + 0.03 * s1, sink: 0.09, twist: -6,
    armL: [-74, -46, 0.16, -132, -4], armR: [-70, 50, -0.2, -136, -6] });
  setR(P, 'neck', 6 * DEG, 0, 0); setR(P, 'head', 6 * DEG, -4 * DEG, 0);
  return P;
}
// A slip: the head and shoulders drop off the line to one side and come back up, the feet staying where they are.
function dodgePose(p) {
  const k = env(p, 0.0, 0.32, 0.95);
  const P = guard(0.2, { sink: 0.07 + 0.09 * k, weight: 0.42 - 0.18 * k, lean: 8 * k, twist: -16 * k });
  setR(P, 'spine', 0, 0, 14 * DEG * k); setR(P, 'chest', 0, 0, 10 * DEG * k);
  setR(P, 'head', 0, 0, 6 * DEG * k);
  return P;
}
// Dying: it takes the blow, the knees go, it folds and goes over backwards onto the ground and lies there, one arm
// out and a knee up. The bake lays the lowest point on the ground each frame, so the turn of the pelvis is the fall.
function lerpPose(A, Bp, k) {
  const P = newPose();
  for (let i = 0; i < P.r.length; i++) P.r[i] = A.r[i] + (Bp.r[i] - A.r[i]) * k;
  for (let i = 0; i < 3; i++) P.root[i] = A.root[i] + (Bp.root[i] - A.root[i]) * k;
  return P;
}
function diePose(p) {
  const buckle = smooth(0.0, 0.3, p), fall = smooth(0.28, 0.72, p);
  const A = guard(0.45, { sink: 0.07 + 0.22 * buckle, lean: -10 * buckle + 26 * buckle, twist: 18 * buckle, weight: 0.42 - 0.2 * buckle,
    armL: armMix(GUARD_ARM.L, [-8, -6, 0.5, -30], buckle), armR: armMix(GUARD_ARM.R, [-14, 10, -0.7, -40], buckle) });
  setR(A, 'head', 4 * DEG * buckle, 12 * DEG * buckle, 8 * DEG * buckle);   // chin in: thrown back, the neck's foot shows over the collar
  const L = lying(0, 0);
  arm(L, 'R', -4, 0, -1.25, -18, 4); arm(L, 'L', -6, -20, 0.32, -64, -10);
  setR(L, 'thighL', -38 * DEG, 0, 12 * DEG); setR(L, 'shinL', 70 * DEG, 0, 0);
  // the head rolled over, as the sprawl's: further, and the back of the neck shows over the collar
  setR(L, 'neck', 10 * DEG, 18 * DEG, 0); setR(L, 'head', 0, 26 * DEG, 12 * DEG);
  setR(L, 'pelvis', -Math.PI / 2, 0, 0);   // on the back: a street clip lays itself down
  return lerpPose(A, L, fall);
}

// Going away (plugins/trip): nobody's hit them, the strings are cut. The head goes first, then the knees fold and they
// sink over them, and the last of it is a slow roll onto the side, the head down after the shoulder. It ends as
// goneFloor lies, the head behind where they stood.
function slumpDownPose(p) {
  const nod = smooth(0, 0.22, p), fold = smooth(0.1, 0.56, p), over = smooth(0.46, 0.95, p);
  const slack = (side) => (side === 'L' ? [-4, 0, 0.12, -14, 2] : [-4, 0, -0.12, -14, 2]);
  const A = guard(0.45, { sink: 0.05 + 0.40 * fold, lean: -8 * (1 - nod) + 20 * nod + 12 * fold, twist: 14 * fold, weight: 0.42 + 0.1 * fold, armL: slack('L'), armR: slack('R') });
  setR(A, 'neck', 12 * DEG * nod, 0, 4 * DEG * nod); setR(A, 'head', 16 * DEG * nod, 0, 8 * DEG * nod);
  return lerpPose(A, laidDown(goneSidePose)(0), over);
}
// Coming round and getting up: the same way back, slower, the push off the floor first and the head last.
const getUpPose = (p) => slumpDownPose(1 - (0.12 * p + 0.88 * smooth(0.04, 1, p)));

// The guard by what's in your hand (paper-doll.js weaponGuard): a gun up at what you're facing, a blade or a club held
// ready. Each is the fist guard's feet and rock with the arms put where that weapon wants them, so the attacks and the
// flinch blend out of it as they do out of the fists. The weapon itself isn't in the hand yet; the hands hold its shape.
// Each weapon guard takes the stance it's held in (`M`, STANCE_MOD): the body leans in or sits back, the weight goes
// forward or back, berserk rocks twice as fast, and pacifist lowers the weapon off you. normal is no change at all.
const NO_MOD = { lean: 0, weight: 0, sink: 0, tw: 0, n: 1, arm: 0, chin: 0 };
const STANCE_MOD = {
  berserk: { lean: 9, weight: 0.16, sink: 0.03, tw: 7, n: 2, arm: -4, chin: -10 },
  aggressive: { lean: 4, weight: 0.08, sink: 0.01, tw: 3, n: 1, arm: -2, chin: -2 },
  cautious: { lean: -4, weight: -0.12, sink: 0.02, tw: -3, n: 1, arm: -6, chin: 6 },
  pacifist: { lean: -8, weight: -0.2, sink: -0.02, tw: 2, n: 1, arm: 22, chin: -6 },
};
const wp = (p, M) => (p * M.n) % 1;
function wm(M, p, o) {
  const s = Math.sin(TAU * p), sh = M.n > 1 ? Math.sin(TAU * p * 7) * 2 : 0;
  const lift = (a) => (a ? [a[0] + M.arm + sh, ...a.slice(1)] : a);
  return { ...o, lean: (o.lean || 0) + M.lean, weight: (o.weight ?? 0.42) + M.weight, sink: (o.sink ?? 0.07) + M.sink,
    twist: (o.twist || 0) + M.tw * s, armL: lift(o.armL), armR: lift(o.armR) };
}
const chin = (P, M, x, y, z) => setR(P, 'head', (x + M.chin) * DEG, y * DEG, z * DEG);
// Both hands on a pistol, squared up to it, arms out and the head down to the sights.
const PISTOL_R = [-95, 24, -0.08, -12, 0], PISTOL_L = [-91, -34, 0.1, -38, 4];
function guardPistolPose(p, M = NO_MOD) {
  p = wp(p, M); const s1 = Math.sin(TAU * p);
  const P = guard(p, wm(M, p, { sink: 0.05, lean: 4, weight: 0.5, twist: 14,
    armR: [PISTOL_R[0] + 1.5 * s1, ...PISTOL_R.slice(1)], armL: [PISTOL_L[0] + 1.5 * s1, ...PISTOL_L.slice(1)] }));
  setR(P, 'neck', 12 * DEG, 4 * DEG, 0); chin(P, M, 10, 0, 0);
  return P;
}
// A long gun in the shoulder: the right elbow up and out, the left hand out under the barrel, the cheek down on the stock.
const RIFLE_R = [-84, 4, -1.3, -122, -6], RIFLE_L = [-98, -44, 0.1, -22, 0];
function guardRiflePose(p, M = NO_MOD) {
  p = wp(p, M); const s1 = Math.sin(TAU * p);
  const P = guard(p, wm(M, p, { sink: 0.06, lean: 6, weight: 0.52, twist: -6,
    armR: RIFLE_R, armL: [RIFLE_L[0] + s1, ...RIFLE_L.slice(1)] }));
  setR(P, 'neck', 14 * DEG, 10 * DEG, 0); chin(P, M, 10, 8, 10);
  return P;
}
// A knife: low and forward, the blade hand down by the belly where it can't be grabbed, the empty hand out in front to
// fend, weaving side to side.
const KNIFE_R = [-58, 36, -0.22, -78, -24], KNIFE_L = [-88, -22, 0.22, -48, 0];
function guardKnifePose(p, M = NO_MOD) {
  p = wp(p, M); const s1 = Math.sin(TAU * p), s2 = Math.sin(2 * TAU * p);
  return guard(p, wm(M, p, { sink: 0.13, lean: 14, weight: 0.5 + 0.04 * s2, twist: 8 * s1,
    armR: [-58, 36, -0.22, -78 + 6 * s1, -24], armL: [-88, -22 + 6 * s2, 0.22, -48, 0] }));
}
// A sword or a machete: the blade hand out at middle height, the point at you, the empty fist pulled back by the chest.
const SWORD_R = [-76, 58, -0.34, -38, -24], SWORD_L = [-54, -40, 0.3, -112, -6];
function guardSwordPose(p, M = NO_MOD) {
  p = wp(p, M); const s1 = Math.sin(TAU * p), s2 = Math.sin(2 * TAU * p + 0.9);
  return guard(p, wm(M, p, { sink: 0.09, lean: 6, weight: 0.46, twist: 18,
    armR: [-76 + 3 * s1, 58, -0.34, -38, -24], armL: armMix(SWORD_L, [-58, -36, 0.26, -106], 0.5 + 0.5 * s2) }));
}
// A club, a pipe, a bat, a flail: cocked by the right ear ready to come down, the left fist out in front.
const CLUB_R = [-140, 10, -0.7, -115, 10];
function guardClubPose(p, M = NO_MOD) {
  p = wp(p, M); const s1 = Math.sin(TAU * p), s2 = Math.sin(2 * TAU * p + 0.9);
  return guard(p, wm(M, p, { sink: 0.08, lean: 6, weight: 0.44, twist: -10 + 3 * s1,
    armR: [-140 + 4 * s2, 10, -0.7, -115, 10], armL: armMix(GUARD_ARM.L, [-66, -30, 0.24, -96], 0.5 + 0.5 * s2) }));
}
// every weapon guard in each stance but normal: guardClubBerserk, guardPistolPacifist and the rest (fight-clips.js)
const WEAPON_GUARDS = { Pistol: guardPistolPose, Rifle: guardRiflePose, Knife: guardKnifePose, Sword: guardSwordPose, Club: guardClubPose };
const STANCE_SUFFIX = { berserk: 'Berserk', aggressive: 'Agg', cautious: 'Caut', pacifist: 'Pacifist' };
const WEAPON_STANCE_CLIPS = Object.entries(WEAPON_GUARDS).flatMap(([w, fn]) => Object.entries(STANCE_SUFFIX).map(([st, sfx]) =>
  ({ name: `guard${w}${sfx}`, frames: 12, dur: st === 'berserk' ? 2.4 : st === 'aggressive' ? 1.8 : 2.8, fn: (p) => fn(p, STANCE_MOD[st]) })));

// ── Weapon attacks. Each starts and ends on its weapon's guard (normal stance), as the fist attacks do on the guard.
// A bat, a pipe, a club: both hands on it, wound back over the right shoulder, and swung flat right through the
// target, the hips turning into it and the weight onto the front foot. The follow-through wraps round.
function atkBatSwingPose(p) {
  const load = env(p, 0.0, 0.3, 0.44), sw = env(p, 0.36, 0.52, 0.92);
  const R = armMix(armMix(CLUB_R, [-118, -14, -1.0, -124, 24], load), [-82, -64, 0.5, -16, -30], sw);
  const L = armMix(armMix(GUARD_ARM.L, [-112, 14, -0.7, -112, 10], load), [-86, -58, 0.4, -26, -20], sw);
  const P = guard(0.1, { sink: 0.08 + 0.03 * load, lean: 4 + 10 * sw, twist: -10 - 30 * load + 66 * sw, weight: 0.36 - 0.1 * load + 0.4 * sw, armR: R, armL: L });
  setR(P, 'head', 8 * DEG, (-14 * load + 18 * sw) * DEG, 0);
  return P;
}
// The short end: both hands on the bat, the butt driven straight out into the chest, and back. Keeps you covered.
function atkBatPokePose(p) {
  const k = env(p, 0.08, 0.3, 0.7);
  const R = armMix(CLUB_R, [-92, 8, -0.2, -20, 10], k), L = armMix(GUARD_ARM.L, [-90, -6, 0.2, -30, 10], k);
  return guard(0.3, { sink: 0.08, lean: 6 + 10 * k, twist: -10 + 8 * k, weight: 0.44 + 0.2 * k, armR: R, armL: L });
}
// A knife driven in low from the belly, the empty hand pulling them onto it.
function atkStabPose(p) {
  const k = env(p, 0.1, 0.3, 0.75);
  return guard(0.2, { sink: 0.13, lean: 14 + 10 * k, twist: 8 * k, weight: 0.5 + 0.22 * k,
    armR: armMix(KNIFE_R, [-88, 12, -0.1, -6, -10], k), armL: armMix(KNIFE_L, [-70, -30, 0.3, -100, 0], k) });
}
// A slash across: the blade out wide right and raked across the front to the left, the body following it.
function atkSlashPose(p) {
  const back = env(p, 0.0, 0.25, 0.4), cut = env(p, 0.32, 0.5, 0.86);
  const R = armMix(armMix(KNIFE_R, [-76, 70, -0.6, -40, -20], back), [-82, -46, 0.4, -24, -30], cut);
  return guard(0.4, { sink: 0.13, lean: 14 + 4 * cut, twist: -16 * back + 30 * cut, weight: 0.5 + 0.1 * cut, armR: R, armL: KNIFE_L });
}
// The berserk stab: the knife up over the head in a fist and brought down again and again.
function atkStabOverPose(p) {
  const h = (a) => env(p, a, a + 0.1, a + 0.22), d = Math.max(h(0.1), h(0.38), h(0.66)), up = 1 - d;
  const R = armMix(armMix(KNIFE_R, [-166, 24, -0.5, -96, 0], smooth(0, 0.1, p) * up * (1 - smooth(0.86, 1, p))), [-64, 16, -0.2, -60, -10], d);
  return guard(0.6, { sink: 0.14 + 0.03 * d, lean: 16 + 12 * d, twist: 6 * d, weight: 0.56 + 0.16 * d, armR: R,
    armL: armMix(KNIFE_L, [-84, -10, 0.3, -30, 10], 0.6) });
}
// A sword cut, high right to low left on the diagonal, stepping into it.
function atkCutPose(p) {
  const up = env(p, 0.0, 0.28, 0.42), cut = env(p, 0.34, 0.5, 0.88);
  const R = armMix(armMix(SWORD_R, [-156, 46, -0.6, -64, -10], up), [-46, -34, 0.4, -18, -30], cut);
  return guard(0.2, { sink: 0.09 + 0.04 * cut, lean: 6 - 4 * up + 16 * cut, twist: 18 - 14 * up + 34 * cut, weight: 0.46 + 0.28 * cut,
    armR: R, armL: SWORD_L });
}
// The point in a straight line, the back leg driving, and recovered.
function atkThrustPose(p) {
  const k = env(p, 0.12, 0.34, 0.8);
  return guard(0.3, { sink: 0.09 + 0.05 * k, lean: 6 + 18 * k, twist: 18 - 10 * k, weight: 0.46 + 0.36 * k,
    armR: armMix(SWORD_R, [-92, 12, -0.1, -4, -10], k), armL: armMix(SWORD_L, [-40, -60, 0.5, -60, 10], k) });
}
// The berserk cleave: both hands up on the hilt over the head and everything brought down through the target.
function atkCleavePose(p) {
  const rear = env(p, 0.0, 0.3, 0.44), drop = env(p, 0.36, 0.52, 0.92);
  const R = armMix(armMix(SWORD_R, [-170, 20, -0.4, -70, 0], rear), [-60, 6, -0.1, -20, -20], drop);
  const L = armMix(armMix(SWORD_L, [-166, -14, 0.4, -74, 0], rear), [-62, -10, 0.1, -24, -20], drop);
  const P = guard(0.4, { sink: 0.09 + 0.1 * drop, lean: -8 * rear + 28 * drop, twist: 10 * drop, weight: 0.4 + 0.34 * drop, armR: R, armL: L });
  setR(P, 'head', (-4 * rear + 14 * drop) * DEG, 0, 0);
  return P;
}
// One shot from the pistol: held, the kick throws both hands up and the head back, and they settle onto the sights.
const kick = (p, a) => env(p, a, a + 0.04, a + 0.3);
function pistolShots(p, at, { lean = 4, weight = 0.5, aim = 0 } = {}) {
  const k = Math.max(...at.map((a) => kick(p, a)));
  const P = guard(0.25, { sink: 0.05, lean: lean - 6 * k, twist: 14, weight: weight - 0.08 * k,
    armR: armMix(PISTOL_R, [-118, 24, -0.08, -30, 0], k), armL: armMix(PISTOL_L, [-112, -34, 0.1, -52, 4], k) });
  setR(P, 'neck', (12 + aim) * DEG, 4 * DEG, 0); setR(P, 'head', (10 + aim - 8 * k) * DEG, 0, 0);
  return P;
}
function atkShootPose(p) { return pistolShots(p, [0.2]); }
function atkShootRapidPose(p) { return pistolShots(p, [0.1, 0.32, 0.54], { lean: 8, weight: 0.58 }); }
// cautious: a long hold on the sights, head right down on them, then the one shot
function atkShootAimedPose(p) { return pistolShots(p, [0.55], { lean: 0, weight: 0.36, aim: 6 * smooth(0, 0.4, p) }); }
// Close in with a pistol: the gun hand comes up and clubs down with the butt, the other hand shoving them off.
function atkPistolWhipPose(p) {
  const up = env(p, 0.0, 0.28, 0.42), down = env(p, 0.34, 0.5, 0.88);
  const R = armMix(armMix(PISTOL_R, [-160, 30, -0.4, -80, 10], up), [-70, 30, -0.2, -20, -20], down);
  return guard(0.2, { lean: 4 + 14 * down, twist: 14 - 10 * up + 24 * down, weight: 0.42 + 0.3 * down, armR: R,
    armL: armMix(PISTOL_L, [-84, -20, 0.6, -30, 40], up) });
}
// A long gun's kick: the shoulder driven back, the muzzle up, the whole body rocking back off the front foot.
function rifleShots(p, at, size = 1) {
  const k = Math.max(...at.map((a) => kick(p, a))) * size;
  const P = guard(0.25, { sink: 0.06, lean: 6 - 10 * k, twist: -6 - 8 * k, weight: 0.52 - 0.18 * k,
    armR: armMix(RIFLE_R, [-96, 4, -1.3, -132, -6], k), armL: armMix(RIFLE_L, [-114, -44, 0.1, -30, 0], k) });
  setR(P, 'neck', 14 * DEG, 10 * DEG, 0); setR(P, 'head', (10 - 8 * k) * DEG, 8 * DEG, 10 * DEG);
  return P;
}
function atkRifleShotPose(p) { return rifleShots(p, [0.2]); }
function atkRifleBurstPose(p) { return rifleShots(p, [0.12, 0.26, 0.4, 0.54], 0.7); }
// ── Firing from one knee: the same guns, down on the right knee (kneelOne) with the left knee up, the body square to
// the target over it. A shot's kick rocks the shoulders back over the knee instead of the feet. The arms are the
// standing ones'; gl/figure-reach.js aimGun and gunHand put the barrel on what's shot at either way.
function kneelShots(p, at, gun, { size = 1, aim = 0, hold = 0 } = {}) {
  const k = at.length ? Math.max(...at.map((a) => kick(p, a))) * size : 0, s1 = Math.sin(TAU * p);
  const P = stance(p, false);
  setR(P, 'pelvis', 0, (gun === 'rifle' ? -14 : -6) * DEG, 2 * DEG);
  kneelOne(P, (4 + 1.5 * s1 * hold) * DEG, { dx: -0.02 });
  setR(P, 'spine', (8 - 8 * k) * DEG, (gun === 'rifle' ? -4 : 4) * DEG, 0);
  setR(P, 'chest', (5 - 4 * k + 1.2 * s1 * hold) * DEG, (gun === 'rifle' ? -6 : 6) * DEG, 0);
  if (gun === 'rifle') {
    armAt(P, 'R', armMix(RIFLE_R, [-96, 4, -1.3, -132, -6], k)); armAt(P, 'L', armMix(RIFLE_L, [-114, -44, 0.1, -30, 0], k));
    setR(P, 'neck', 14 * DEG, 10 * DEG, 0); setR(P, 'head', (10 + aim - 8 * k) * DEG, 8 * DEG, 10 * DEG);
  } else {
    armAt(P, 'R', armMix(PISTOL_R, [-118, 24, -0.08, -30, 0], k)); armAt(P, 'L', armMix(PISTOL_L, [-112, -34, 0.1, -52, 4], k));
    setR(P, 'neck', (12 + aim) * DEG, 4 * DEG, 0); setR(P, 'head', (10 + aim - 8 * k) * DEG, 0, 0);
  }
  return P;
}
function guardPistolKneelPose(p) { return kneelShots(p, [], 'pistol', { hold: 1 }); }
function guardRifleKneelPose(p) { return kneelShots(p, [], 'rifle', { hold: 1 }); }
function atkShootKneelPose(p) { return kneelShots(p, [0.2], 'pistol'); }
function atkShootRapidKneelPose(p) { return kneelShots(p, [0.1, 0.32, 0.54], 'pistol', { size: 0.85 }); }
function atkShootAimedKneelPose(p) { return kneelShots(p, [0.55], 'pistol', { aim: 6 * smooth(0, 0.4, p) }); }
function atkRifleShotKneelPose(p) { return kneelShots(p, [0.2], 'rifle', { size: 0.8 }); }
function atkRifleBurstKneelPose(p) { return kneelShots(p, [0.12, 0.26, 0.4, 0.54], 'rifle', { size: 0.55 }); }
// The butt stroke: the stock swung round and forward into a face, the left hand pushing the barrel through.
function atkButtStrokePose(p) {
  const back = env(p, 0.0, 0.26, 0.4), hit = env(p, 0.32, 0.48, 0.86);
  const R = armMix(armMix(RIFLE_R, [-50, -10, -1.4, -110, -6], back), [-100, -40, -0.3, -40, -10], hit);
  const L = armMix(armMix(RIFLE_L, [-70, -50, 0.3, -60, 0], back), [-70, -20, 0.4, -90, 0], hit);
  return guard(0.2, { sink: 0.06, lean: 4 + 14 * hit, twist: -6 - 20 * back + 40 * hit, weight: 0.46 + 0.3 * hit, armR: R, armL: L });
}

// ── The stances, each its own body (plugins/weapon `fight <stance>`). Aggressive and cautious keep threatAgg and
// threatCaut; berserk and pacifist get their own guard, and each stance its own attack (fight-clips.js).
// Berserk: chest out, chin up, the fists low and wide and shaking, bouncing hard on the front foot. Asking for it.
function threatBerserkPose(p) {
  const s1 = Math.sin(TAU * p), s2 = Math.sin(2 * TAU * p), tr = Math.sin(TAU * p * 6) * 0.5;
  const P = guard(p, { lean: 14 + 3 * s2, weight: 0.64 + 0.06 * s1, sink: 0.1 + 0.03 * Math.abs(s2), twist: 8 * s1,
    armL: [-46 + 4 * tr, -54, 0.4, -96 + 6 * s2, -14], armR: [-40 - 4 * tr, 58, -0.44, -100 - 6 * s1, -14] });
  setR(P, 'neck', 2 * DEG, 0, 0); setR(P, 'head', (-6 + 3 * s2) * DEG, 6 * DEG * s1, 4 * DEG * s1);
  return P;
}
// Pacifist: square on, weight right back, both hands open and out at chest height, palms to you: I don't want this.
function threatPacifistPose(p) {
  const s1 = Math.sin(TAU * p);
  const P = guard(p, { lean: -8, weight: 0.2 + 0.03 * s1, sink: 0.05, twist: 12,
    armL: [-70 + 2 * s1, -18, 0.6, -60, 40], armR: [-68 - 2 * s1, 22, -0.6, -62, 40] });
  setR(P, 'neck', -2 * DEG, 0, 0); setR(P, 'head', -4 * DEG, 8 * DEG * s1, 4 * DEG);
  return P;
}
// Berserk's attack: a wild haymaker wound all the way round, thrown with everything, the follow-through carrying the
// body past square, the left arm flung out for balance.
function atkHaymakerPose(p) {
  const back = env(p, 0.0, 0.3, 0.44), hit = env(p, 0.34, 0.5, 0.9);
  const R = armMix(armMix(GUARD_ARM.R, [-20, 10, -1.3, -110, -10], back), [-84, 96, -0.2, -24, -10], hit);
  const P = guard(0.15, { sink: 0.1 + 0.04 * back, twist: -40 * back + 62 * hit, lean: -4 * back + 18 * hit,
    weight: 0.36 - 0.12 * back + 0.46 * hit, armR: R, armL: armMix(GUARD_ARM.L, [-30, -80, 0.6, -40, 10], back + hit * 0.6) });
  setR(P, 'head', (8 + 8 * hit) * DEG, -10 * DEG * back + 16 * DEG * hit, 0);
  return P;
}
// Aggressive's attack: jab, cross, left hook in one run, the hips driving each one round.
function atkComboPose(p) {
  const j = env(p, 0.04, 0.14, 0.28), c = env(p, 0.26, 0.38, 0.54), h = env(p, 0.52, 0.66, 0.9);
  const L = armMix(armMix(GUARD_ARM.L, [-90, -12, 0.06, -8], j), [-88, -70, 0.2, -92, -10], h);
  const R = armMix(GUARD_ARM.R, [-92, 30, -0.06, -6], c);
  return guard(0.25, { twist: -10 * j + 30 * c - 34 * h, lean: 5 * j + 10 * c + 6 * h, weight: 0.5 + 0.14 * c, armL: L, armR: R });
}
// Cautious's attack: the shell held, a parry off the left glove, then one short cross straight back in behind it.
function atkCounterPose(p) {
  const parry = env(p, 0.02, 0.18, 0.4), cross = env(p, 0.4, 0.52, 0.82);
  const L = armMix([-74, -46, 0.16, -132, -4], [-90, -62, 0.7, -110, 20], parry);
  const R = armMix([-70, 50, -0.2, -136, -6], [-88, 28, -0.1, -20], cross);
  const P = guard(0.3, { lean: -4 * parry + 8 * cross, weight: 0.3 - 0.06 * parry + 0.24 * cross, twist: -6 + 8 * parry + 24 * cross,
    armL: L, armR: R });
  setR(P, 'neck', 8 * DEG, 0, 0); setR(P, 'head', 8 * DEG, -4 * DEG, 6 * DEG * parry);
  return P;
}
// Pacifist's attack: a two-handed shove to the chest to make room, and straight back off it.
function atkShovePose(p) {
  const load = env(p, 0.0, 0.2, 0.36), push = env(p, 0.3, 0.44, 0.84);
  const arm2 = (side) => armMix(armMix(side > 0 ? [-70, -18, 0.6, -60, 40] : [-68, 22, -0.6, -62, 40],
    side > 0 ? [-60, -24, 0.4, -120, 40] : [-60, 24, -0.4, -120, 40], load), side > 0 ? [-88, -14, 0.2, -10, 60] : [-88, 14, -0.2, -10, 60], push);
  return guard(0.4, { lean: -4 * load + 16 * push, weight: 0.24 - 0.04 * load + 0.4 * push, sink: 0.06 + 0.04 * load, twist: 12 * (1 - push),
    armL: arm2(1), armR: arm2(-1) });
}
// A heavy hit (a critical): knocked half round, the knees giving, a stagger back off the front foot, and back up.
function hitHardPose(p) {
  const k = env(p, 0.0, 0.12, 0.92), knee = env(p, 0.08, 0.3, 0.8);
  const P = guard(0.45, { sink: 0.07 + 0.12 * knee, lean: -26 * k + 14 * knee, twist: 30 * k, weight: 0.42 - 0.32 * k,
    armL: armMix(GUARD_ARM.L, [-10, -30, 0.9, -40, 10], k), armR: armMix(GUARD_ARM.R, [-14, 40, -1.0, -50, 10], k) });
  setR(P, 'spine', -8 * DEG * k, 10 * DEG * k, 10 * DEG * k);
  setR(P, 'neck', -18 * DEG * k, 16 * DEG * k, 0); setR(P, 'head', -24 * DEG * k, 22 * DEG * k, 16 * DEG * k);
  return P;
}

// ── Scavenging (plugins/scavenging, roomstage's `clip`). ──
// Down on the right knee (plant): the left foot flat out in front with its knee up, the right knee on the ground under
// the hips with the toes tucked behind, the hips leaning `lean` (radians) forward of the knee.
function kneelOne(P, lean, o = {}) {
  const A = Math.hypot(...BONES[B.shinL][2]), Bn = Math.hypot(...BONES[B.footL][2]);
  const [ay, dz] = ankleAt(TUCK), back = Math.sqrt(Math.max(0, Bn * Bn - (ay - KNEE_UP) ** 2));
  return plant(P, { L: { x: 0.17, z: 0.4, turn: 16 }, R: { x: -0.1, z: -back - dz, turn: 4, heel: TUCK, lift: 0.013 } },   // (the tucked toes bend 13 mm under the pad: lifted onto the floor)
    { shift: 0, weight: 0.45, dx: o.dx || 0, dz: A * Math.sin(lean), y: KNEE_UP + A * Math.cos(lean) - REST[B.thighL][1] });
}
// Going through the rubble by hand: down on one knee, the left forearm braced across the raised knee, the right hand
// down in the debris turning things over and tossing them aside, the head down over it, and a glance up now and then.
function scavengePose(p) {
  const P = stance(p, false), dig = Math.sin(3 * TAU * p), flick = bump(p, 0.3, 0.04) + bump(p, 0.62, 0.04), look = bump(p, 0.82, 0.05);
  setR(P, 'pelvis', 0, -8 * DEG, 3 * DEG);
  kneelOne(P, (6 + 3 * dig) * DEG, { dx: -0.02 });
  setR(P, 'spine', (34 - 8 * look) * DEG, -10 * DEG, -4 * DEG); setR(P, 'chest', (16 - 6 * look) * DEG, -6 * DEG + 4 * DEG * dig, 0);
  // braced on the knee: the forearm across it, the hand hanging off the far side
  arm(P, 'L', -50, -24, 0.1, -40, -14);
  // in the debris, out to the right: a scrape, a lift, a flick aside
  arm(P, 'R', -62 - 8 * dig - 15 * flick, 12 + 18 * dig, -0.05 - 0.25 * flick, -10 - 14 * dig, -24 + 30 * flick);
  setR(P, 'neck', (14 - 16 * look) * DEG, -6 * DEG, 0); setR(P, 'head', (22 - 30 * look) * DEG, (-10 + 22 * look) * DEG, 4 * DEG);
  return P;
}
// Digging with a shovel, a spit a cycle: the blade set in, the right foot up on it and pressed down, the handle levered
// back, the spit lifted, and swung round and tossed off to the left. The left fist is on the top of the handle and the
// right further down; gl/room-held.js draws the shovel through both.
function digPose(p) {
  const P = stance(p, false);
  const set = smooth(0, 0.12, p) * (1 - smooth(0.8, 0.95, p)), foot = smooth(0.16, 0.24, p) * (1 - smooth(0.34, 0.4, p));
  // the foot comes up off the ground before it goes forward, and goes back before it comes down (a foot that moved on the floor slid)
  const up = smooth(0.12, 0.17, p) * (1 - smooth(0.39, 0.44, p));
  const lever = smooth(0.36, 0.5, p) * (1 - smooth(0.54, 0.62, p)), lift = smooth(0.54, 0.66, p) * (1 - smooth(0.84, 0.96, p));
  const toss = smooth(0.66, 0.76, p) * (1 - smooth(0.82, 0.94, p)), swing = Math.max(lift, toss);
  setR(P, 'pelvis', 0, (-6 + 14 * swing) * DEG, 0);
  // the left foot ahead and out; the right comes up onto the blade's tread in front, then back to where it stood
  plant(P, { L: { x: 0.2, z: 0.14, turn: 20 }, R: { x: -0.12, z: mixN(-0.12, 0.26, foot), turn: 8, lift: 0.03 * up + 0.09 * foot, heel: 6 * foot } },
    { weight: 0.45 + 0.5 * foot - 0.15 * toss, sink: 0.04 + 0.05 * lever + 0.12 * lift, dz: -0.04 * lever + 0.04 * swing });
  setR(P, 'spine', (8 + 10 * set - 10 * lever + 22 * lift) * DEG, (6 + 24 * toss) * DEG, 0);
  setR(P, 'chest', (4 + 6 * set - 4 * lever + 8 * lift) * DEG, (4 + 20 * toss) * DEG, 0);
  // the top hand: forward over the blade, pulled back in to the hip on the lever, then up and across for the throw
  let lf = -22 - 6 * set, ltw = -62, lab = 0.17, lel = -80;
  lf = mixN(lf, 12, lever); lel = mixN(lel, -95, lever);
  lf = mixN(lf, -5, lift); lel = mixN(lel, -45, lift);
  lf = mixN(lf, 0, toss); ltw = mixN(ltw, -50, toss); lab = mixN(lab, 0.12, toss); lel = mixN(lel, -30, toss);
  arm(P, 'L', lf, ltw, lab, lel, -10);
  // the bottom hand: down the shaft, pushing on the set, low under the load on the lift, and out with the toss
  let rf = -30 - 6 * set, rtw = 34, rab = 0.06, rel = -8;
  rf = mixN(rf, -38, lever);
  rf = mixN(rf, -55, lift); rel = mixN(rel, -15, lift);
  rf = mixN(rf, -82, toss); rtw = mixN(rtw, 50, toss); rab = mixN(rab, 0, toss); rel = mixN(rel, -10, toss);
  arm(P, 'R', rf, rtw, rab, rel, -14);
  setR(P, 'neck', (10 + 8 * set) * DEG, 0, 0); setR(P, 'head', (18 + 6 * foot - 8 * toss) * DEG, 14 * toss * DEG, 0);
  return P;
}

// ── The slums (docs/proposals/old-coldwater.md, glass/street-life.js SLUM_PLANS): what life with nothing looks like on
// the street. Nobody in these is doing anything; that's the point of them. ──
// Warming the hands over a fire drum: hunched forward, both hands out low over it, rubbing them now and then.
function slumWarmPose(p) {
  const P = stance(p), rub = held(p, 0.3, 0.55) * Math.sin(6 * TAU * p), s1 = Math.sin(TAU * p);
  setR(P, 'spine', (12 + 2 * s1) * DEG, 0, 0); setR(P, 'chest', 8 * DEG, 0, 0);
  arm(P, 'L', -46 + 6 * rub, -30, 0.08 - 0.06 * rub, -58, 18);
  arm(P, 'R', -46 - 6 * rub, 30, -0.08 + 0.06 * rub, -58, 18);
  setR(P, 'neck', 8 * DEG, 0, 0); setR(P, 'head', (14 + 3 * s1) * DEG, 6 * DEG * Math.sin(TAU * p * 0.5), 0);
  return P;
}
// On the nod, standing: the trunk folds slowly forward over most of a cycle, the head going down with it, and then
// the jerk back up. The arms hang dead.
function slumNodPose(p) {
  const P = stance(p), down = smooth(0.05, 0.78, p) * (1 - smooth(0.8, 0.84, p)), jerk = bump(p, 0.82, 0.015);
  setR(P, 'spine', (6 + 30 * down - 10 * jerk) * DEG, 0, 4 * DEG * down);
  setR(P, 'chest', (4 + 16 * down) * DEG, 0, 3 * DEG * down);
  armTo(P, 'L', 'hangL'); armTo(P, 'R', 'hangR');
  setR(P, 'uarmL', (-2 + 20 * down) * DEG, 0, 0.07); setR(P, 'uarmR', (-2 + 20 * down) * DEG, 0, -0.07);
  setR(P, 'neck', (10 + 26 * down) * DEG, 0, 0); setR(P, 'head', (8 + 24 * down - 20 * jerk) * DEG, 0, 6 * DEG * down);
  return P;
}
// Twitchy: scratching the left forearm hard and fast, looking down at it, then round over the shoulder, and back to it.
function slumItchPose(p) {
  const P = stance(p), go = held(p, 0.05, 0.6), w = Math.sin(14 * TAU * p) * go, look = bump(p, 0.75, 0.05);
  arm(P, 'L', -38, -40, 0.12, -84, -10);
  arm(P, 'R', -30 + 6 * w, 46, -0.02, -96 + 8 * w, -14 + 10 * w);
  setR(P, 'spine', 6 * DEG, 0, 0);
  setR(P, 'neck', (16 - 18 * look) * DEG, 30 * DEG * look, 0); setR(P, 'head', (20 - 26 * look) * DEG, 36 * DEG * look, 0);
  return P;
}
// Asking: down on one knee by the way through, the right hand held out cupped and the head down, looking up as
// somebody comes past.
function slumBegPose(p) {
  const P = stance(p, false), up = bump(p, 0.4, 0.07) + bump(p, 0.85, 0.05);
  kneelOne(P, 4 * DEG, { dx: -0.02 });
  setR(P, 'spine', 14 * DEG, 0, 0); setR(P, 'chest', 6 * DEG, 0, 0);
  arm(P, 'R', -54 + 6 * up, 24, -0.04, -26, -24);
  arm(P, 'L', -40, -24, 0.1, -50, -14);
  setR(P, 'neck', (22 - 20 * up) * DEG, 0, 0); setR(P, 'head', (24 - 30 * up) * DEG, 0, 0);
  return P;
}
// A swig from a bottle, then a long while with it hanging off the fingers, then another.
function slumSwigPose(p) {
  const q = (p * 1.6) % 1;
  const P = drinkPose(q < 0.6 ? q / 0.6 : 0);
  setR(P, 'spine', 4 * DEG, 0, 3 * DEG);
  return P;
}
// Withdrawal, or the cold: the arms wrapped round the body, a fast shake through the shoulders, a slow rock.
function slumShiverPose(p) {
  const P = stance(p), sh = Math.sin(23 * TAU * p), rock = Math.sin(2 * TAU * p);
  armTo(P, 'L', 'claspL'); armTo(P, 'R', 'claspR');
  setR(P, 'handL', 0, 0, 4 * DEG * sh); setR(P, 'handR', 0, 0, -4 * DEG * sh);
  setR(P, 'spine', (8 + 4 * rock) * DEG, 0, 0); setR(P, 'chest', (6 + 1.2 * sh) * DEG, 1.5 * DEG * sh, 0);
  setR(P, 'neck', 14 * DEG, 0, 0); setR(P, 'head', (12 + 1.5 * sh) * DEG, 8 * DEG * rock, 0);
  return P;
}

// The crowd's run is ROOM's run gait (actor-gait.js RUN_GAIT), baked: set once the gaits are built, below.
let runGait = null;
// and its jump the close-up figure's (actor-jump.js), which hangs in the air by its hips (`airs`)
let leaps = null;
// and its dance one of the club's steps (actor-club.js), sixteen beats of it
let clubStep = null;
const hopClip = (name, i) => { const at = (p) => Math.min(0.999, p / HOP_END); return { name, frames: 16, dur: 0.95, fn: (p) => leaps[i].fn(at(p)), airs: (p) => leaps[i].face(at(p)).hang }; };
// Frames per clip and seconds per cycle. The walk's cycle time is only its nominal pace: in the game
// its phase follows the distance walked (see actorStrideM), so it is never read as a clock.
// The standing clips are slow, so they bake few frames; the shader blends between neighbours.
const CLIPS = [
  { name: 'walk', frames: 32, dur: 1.10, fn: walkPose, walk: true },
  { name: 'idle', frames: 48, dur: 4.0, fn: idlePose },
  { name: 'wave', frames: 32, dur: 1.6, fn: wavePose },
  { name: 'talk', frames: 32, dur: 4.4, fn: talkPose },
  { name: 'listen', frames: 24, dur: 6.0, fn: listenPose },
  { name: 'wait', frames: 16, dur: 6.0, fn: waitPose },
  { name: 'phone', frames: 20, dur: 6.0, fn: phonePose },
  { name: 'smoke', frames: 36, dur: 9.0, fn: smokePose },
  { name: 'sit', frames: 12, dur: 8.0, fn: sitPose },
  { name: 'cheer', frames: 28, dur: 1.2, fn: cheerPose },
  // ⚠ NEW CLIPS GO ON THE END: windshield.js PARK_CLIP and the arms' figure lists index this list.
  // A smoker's (glass/street-life.js): leaning on a wall with one going or with the arms folded, and walking with
  // one, which is the walk four strides at a time (`of`, `n`): 16 frames a stride, where the walk has 32, because
  // nobody close enough to count them is drawn with the bake.
  { name: 'leanSmoke', frames: 36, dur: 9.0, fn: leanSmokePose },
  { name: 'leanWall', frames: 16, dur: 6.0, fn: leanWallPose },
  { name: 'walkSmoke', frames: 16 * WALK_SMOKE_STRIDES, dur: 1.10 * WALK_SMOKE_STRIDES, fn: walkSmokePose, walk: true, of: 'walk', n: WALK_SMOKE_STRIDES },
  // Out cold on the ground: somebody the vehicle you're in has knocked flying (windshield.js streetRag) lands in it.
  // ⚠ Laid down here: the room's `sprawl` is put on its bed by placeOf, and nothing does that for the street's. Without
  // it they stood in the road with their arms out, which is how it shipped.
  { name: 'sprawl', frames: 8, dur: 9, fn: laidDown(sprawlPose) },
  // At the beach (plugins/beach, windshield.js drawBeachProps): on a towel in the sun, and out in the water.
  { name: 'sunbathe', frames: 12, dur: 14, fn: sunbathePose },
  { name: 'swim', frames: 24, dur: 1.6, fn: swimPose },
  // An enemy in the street (plugins/streetfoes): the guard it stands in, three attacks, a flinch and a fall. The
  // attacks, the flinch and the fall play once from their start (windshield.js drawStreetFoes holds the phase).
  { name: 'threat', frames: 24, dur: 2.4, fn: threatPose },
  { name: 'atkSwing', frames: 20, dur: 0.95, fn: atkSwingPose },
  { name: 'atkJab', frames: 20, dur: 0.9, fn: atkJabPose },
  { name: 'atkLunge', frames: 20, dur: 1.1, fn: atkLungePose },
  { name: 'hit', frames: 12, dur: 0.55, fn: hitPose },
  { name: 'die', frames: 20, dur: 1.6, fn: diePose },
  // what each kind of enemy swings with (windshield.js FOE_ATKS_OF): law's baton, a mutant's claw and its maul
  { name: 'atkBaton', frames: 20, dur: 1.0, fn: atkBatonPose },
  { name: 'atkClaw', frames: 20, dur: 0.9, fn: atkClawPose },
  { name: 'atkMaul', frames: 24, dur: 1.3, fn: atkMaulPose },
  // the guard by stance (berserk and aggressive, cautious and pacifist), and a slip off the line when a swing misses
  { name: 'threatAgg', frames: 24, dur: 1.6, fn: threatAggPose },
  { name: 'threatCaut', frames: 24, dur: 3.0, fn: threatCautPose },
  { name: 'dodge', frames: 16, dur: 0.6, fn: dodgePose },
  // the guard by weapon (paper-doll.js weaponGuard): a gun two-handed, a long gun shouldered, a knife, a sword, a club
  { name: 'guardPistol', frames: 16, dur: 2.4, fn: guardPistolPose },
  { name: 'guardRifle', frames: 16, dur: 2.6, fn: guardRiflePose },
  { name: 'guardKnife', frames: 24, dur: 1.8, fn: guardKnifePose },
  { name: 'guardSword', frames: 20, dur: 2.2, fn: guardSwordPose },
  { name: 'guardClub', frames: 20, dur: 2.0, fn: guardClubPose },
  // the stances, each its own guard and attack (berserk, pacifist; aggressive's combo, cautious's counter), and a heavy hit
  { name: 'threatBerserk', frames: 24, dur: 1.2, fn: threatBerserkPose },
  { name: 'threatPacifist', frames: 16, dur: 3.4, fn: threatPacifistPose },
  { name: 'atkHaymaker', frames: 24, dur: 1.15, fn: atkHaymakerPose },
  { name: 'atkCombo', frames: 28, dur: 1.2, fn: atkComboPose },
  { name: 'atkCounter', frames: 20, dur: 0.95, fn: atkCounterPose },
  { name: 'atkShove', frames: 20, dur: 1.0, fn: atkShovePose },
  { name: 'hitHard', frames: 16, dur: 0.85, fn: hitHardPose },
  // the weapon attacks (fight-clips.js picks them by weapon and stance)
  { name: 'atkBatSwing', frames: 24, dur: 1.15, fn: atkBatSwingPose },
  { name: 'atkBatPoke', frames: 16, dur: 0.8, fn: atkBatPokePose },
  { name: 'atkStab', frames: 16, dur: 0.7, fn: atkStabPose },
  { name: 'atkSlash', frames: 20, dur: 0.85, fn: atkSlashPose },
  { name: 'atkStabOver', frames: 28, dur: 1.2, fn: atkStabOverPose },
  { name: 'atkCut', frames: 20, dur: 1.0, fn: atkCutPose },
  { name: 'atkThrust', frames: 16, dur: 0.85, fn: atkThrustPose },
  { name: 'atkCleave', frames: 24, dur: 1.25, fn: atkCleavePose },
  { name: 'atkShoot', frames: 16, dur: 0.6, fn: atkShootPose },
  { name: 'atkShootRapid', frames: 24, dur: 0.9, fn: atkShootRapidPose },
  { name: 'atkShootAimed', frames: 20, dur: 1.3, fn: atkShootAimedPose },
  { name: 'atkPistolWhip', frames: 20, dur: 0.95, fn: atkPistolWhipPose },
  { name: 'atkRifleShot', frames: 16, dur: 0.7, fn: atkRifleShotPose },
  { name: 'atkRifleBurst', frames: 24, dur: 0.9, fn: atkRifleBurstPose },
  { name: 'guardPistolKneel', frames: 16, dur: 2.4, fn: guardPistolKneelPose },
  { name: 'guardRifleKneel', frames: 16, dur: 2.6, fn: guardRifleKneelPose },
  { name: 'atkShootKneel', frames: 16, dur: 0.6, fn: atkShootKneelPose },
  { name: 'atkShootRapidKneel', frames: 24, dur: 0.9, fn: atkShootRapidKneelPose },
  { name: 'atkShootAimedKneel', frames: 20, dur: 1.3, fn: atkShootAimedKneelPose },
  { name: 'atkRifleShotKneel', frames: 16, dur: 0.7, fn: atkRifleShotKneelPose },
  { name: 'atkRifleBurstKneel', frames: 24, dur: 0.9, fn: atkRifleBurstKneelPose },
  { name: 'atkButtStroke', frames: 20, dur: 1.0, fn: atkButtStrokePose },
  // and every weapon guard in each stance (guardClubBerserk ... guardRiflePacifist)
  ...WEAPON_STANCE_CLIPS,
  // scavenging (plugins/scavenging): by hand on one knee, and with a shovel
  { name: 'scavenge', frames: 24, dur: 6.0, fn: scavengePose },
  { name: 'dig', frames: 32, dur: 2.8, fn: digPose },
  // the slums (glass/street-life.js SLUM_PLANS): at the fire drum, on the nod, itching, asking, a bottle, shaking
  { name: 'slumWarm', frames: 24, dur: 6.0, fn: slumWarmPose },
  { name: 'slumNod', frames: 24, dur: 9.0, fn: slumNodPose },
  { name: 'slumItch', frames: 32, dur: 5.0, fn: slumItchPose },
  { name: 'slumBeg', frames: 16, dur: 8.0, fn: slumBegPose },
  { name: 'slumSwig', frames: 24, dur: 10.0, fn: slumSwigPose },
  { name: 'slumShiver', frames: 32, dur: 4.0, fn: slumShiverPose },
  // Running after somebody (SPECTER-PD on a call, glass/street-gait.js): ROOM's run gait as it is, so the crowd's body
  // and the close-up figure take the same steps; it leaves the floor between them (`fly`) and is stood on its own floor,
  // not its lowest sole (`lifts`, clipAir). Its phase is the distance run, as the walk's is.
  { name: 'run', frames: 24, dur: 0.62, fn: (p) => runGait.fn(p), walk: true, fly: true, lifts: true },
  // Another player's jump, standing and off a run (jump-seen.js hopDraw), played by how far through it they are.
  hopClip('hop', 0), hopClip('hopRun', 1),
  // Somebody dancing, whose own figure isn't built yet or who's seen from the next room (oneworld-people.js clipOf). ⚠ The
  // bake is a texture a frame high and WebGL2 only promises 2048: with this one it's 1948.
  { name: 'crowdDance', frames: 80, dur: 16 * DANCE_BEAT, fn: (p) => clubStep(p) },
];
export const ACTOR_CLIPS = CLIPS.map(({ name, frames, dur }) => ({ name, frames, dur }));
// The clips that walk, whose phase is the distance walked over actorStrideM(name) rather than the clock.
export const ACTOR_WALKS = new Set(CLIPS.filter((c) => c.walk).map((c) => c.name));
// The clips with a cigarette in the right hand, which gl/actor-smoke.js draws and lights.
export const ACTOR_SMOKES = new Set(['smoke', 'leanSmoke', 'walkSmoke']);
// Never baked: actorSkinAt plays them. 'once' runs from its start and holds there, so the Stage
// gives it a phase of its own (room-stage.js eased) rather than a looping one.
const ROOM_CLIPS = [
  { name: 'prep', dur: 6.0, fn: prepPose },
  { name: 'dominant', dur: 5.0, fn: dominantPose },
  { name: 'presentWide', dur: 6.5, fn: presentWidePose },
  { name: 'talkPlanted', frames: 32, dur: 4.4, fn: talkPlantedPose },
  { name: 'tpose', dur: 4.0, fn: tposePose },
  { name: 'machine', dur: 6.0, fn: machinePose }, { name: 'machineLook', dur: 9.0, fn: machineLookPose },
  { name: 'snort', dur: 6.5, fn: snortPose, once: true },
  { name: 'inject', dur: 7.5, fn: injectPose, once: true },
  { name: 'swallow', dur: 5.0, fn: swallowPose, once: true },
  { name: 'huff', dur: 7.0, fn: huffPose, once: true },
  { name: 'drink', dur: 6.0, fn: drinkPose, once: true },
  { name: 'idleShift', dur: 10, fn: idleShiftPose }, { name: 'idleLook', dur: 10, fn: idleLookPose },
  { name: 'idleHip', dur: 10, fn: hipPose }, { name: 'idleHipR', dur: 10, fn: hipRPose },
  { name: 'idleHips', dur: 10, fn: hipsPose }, { name: 'idleLookUp', dur: 10, fn: lookUpPose }, { name: 'idleWipe', dur: 10, fn: idleWipePose },
  { name: 'idleCough', dur: 10, fn: idleCoughPose, face: (p) => ({ open: 0.32 * Math.min(1, idleCoughK(p)), round: 0.4 }) },
  { name: 'idleCollar', dur: 10, fn: collarPose }, { name: 'idleClasp', dur: 10, fn: claspPose }, { name: 'idleShrug', dur: 10, fn: idleShrugPose },
  { name: 'idleSwing', dur: 10, fn: swingPose }, { name: 'idleSway', dur: 10, fn: swayPose },
  { name: 'idlePockets', dur: 10, fn: pocketsPose }, { name: 'idleBehind', dur: 10, fn: behindPose },
  { name: 'idleScratch', dur: 10, fn: scratchPose }, { name: 'idleNeck', dur: 10, fn: neckPose },
  { name: 'idleWatch', dur: 10, fn: watchPose }, { name: 'idleStretch', dur: 10, fn: stretchPose },
  { name: 'idleYawn', dur: 10, fn: yawnPose, face: (p) => ({ open: yawnK(p), shut: yawnK(p) }) },
  { name: 'idleSigh', dur: 10, fn: sighPose, face: (p) => ({ open: 0.22 * smooth(0.38, 0.44, p) * (1 - smooth(0.54, 0.66, p)), round: 0.5 }) },
  { name: 'sitRest', dur: 10, fn: sitRestPose }, { name: 'sitClasp', dur: 10, fn: sitClaspPose },
  { name: 'sitLean', dur: 10, fn: sitLeanPose }, { name: 'sitBack', dur: 10, fn: sitBackPose }, { name: 'sitSprawl', dur: 12, fn: sitSprawlPose }, { name: 'sitBar', dur: 9, fn: sitBarPose }, { name: 'sitBarSmoke', dur: 11, fn: sitBarSmokePose }, { name: 'sitFold', dur: 10, fn: sitFoldPose },
  { name: 'sitMug', dur: 10, fn: sitMugPose }, { name: 'sitCan', dur: 9, fn: sitCanPose }, { name: 'sitBook', dur: 12, fn: sitBookPose },
  { name: 'sitRemote', dur: 8, fn: sitRemotePose }, { name: 'sitGame', dur: 6, fn: gamePose(0) }, { name: 'lieBook', dur: 12, fn: lieBookPose },
  { name: 'sitCross', dur: 12, fn: sitCrossPose }, { name: 'sitCrossR', dur: 12, fn: sitCrossRPose }, { name: 'sitAnkles', dur: 11, fn: sitAnklesPose }, { name: 'sitTuck', dur: 9, fn: sitTuckPose },
  // side by side with somebody (ACTOR_PAIR_ACTS): the other one on the left, and on the right
  ...[['sitChat', sitChatPose, 6], ['sitListen', sitListenPose, 6], ['sitLaughPair', sitLaughPairPose, 5, LAUGH_FACE], ['sitShowPhone', sitShowPhonePose, 7], ['sitLookPhone', sitLookPhonePose, 7], ['sitNudge', sitNudgePose, 4, LAUGH_FACE], ['sitNudged', sitNudgedPose, 4],
    ['sitCheers', sitCheersPose, 6], ['sitGamePair', gamePose(0, 0.3), 5], ['sitGameWin', gamePose(1, 0.8), 5, LAUGH_FACE], ['sitGameLose', gamePose(-1), 5], ['sitPassRemote', sitPassRemotePose, 5]]
    .flatMap(([n, fn, dur, face]) => [{ name: n + 'L', dur, fn, ...(face ? { face } : {}) }, { name: n + 'R', dur, fn: toRight(fn), ...(face ? { face } : {}) }]),
  { name: 'sitPhone', dur: 6, fn: sitPhonePose }, { name: 'sitRead', dur: 9, fn: sitReadPose }, { name: 'sitDrink', dur: 10, fn: sitDrinkPose },
  { name: 'sitSmoke', dur: 9, fn: sitSmokePose }, { name: 'sitDrive', dur: 6, fn: sitDrivePose }, { name: 'sitDriveWave', dur: 1.6, fn: sitDriveWavePose }, { name: 'sitDoze', dur: 10, fn: sitDozePose, face: () => ({ shut: 1 }) },
  { name: 'sitSlump', dur: 10, fn: sitSlumpPose, face: () => ({ shut: 1, open: 0.18 }) },
  // at a table with a habit (client/shared/table-stash.js): the stage gives the phase, off the session's clock
  { name: 'sitCut', dur: 8, fn: sitCutPose }, { name: 'sitLine', dur: 8, fn: sitLinePose, face: (p) => ({ shut: smooth(0.5, 0.56, p) * (1 - smooth(0.8, 0.9, p)) }) },
  { name: 'sitSort', dur: 6, fn: sitSortPose }, { name: 'sitPill', dur: 6.5, fn: sitPillPose, face: (p) => ({ open: 0.2 * smooth(0.28, 0.32, p) * (1 - smooth(0.36, 0.4, p)) }) },
  { name: 'sitPack', dur: 6, fn: sitPackPose }, { name: 'sitPipe', dur: 11, fn: sitPipePose, face: (p) => ({ round: smooth(0.62, 0.68, p) * (1 - smooth(0.84, 0.96, p)), open: 0.15 * smooth(0.62, 0.68, p) * (1 - smooth(0.84, 0.96, p)) }) },
  { name: 'sitCook', dur: 9, fn: sitCookPose }, { name: 'sitTie', dur: 10, fn: sitOf(injectPose, 12) },
  { name: 'sitShake', dur: 4, fn: sitShakePose }, { name: 'sitHuff', dur: 9, fn: sitOf(huffPose, 6) }, { name: 'sitPour', dur: 5, fn: sitPourPose },
  { name: 'lieBack', dur: 12, fn: lieBackPose }, { name: 'lieArm', dur: 10, fn: lieArmPose }, { name: 'liePhone', dur: 8, fn: liePhonePose }, { name: 'liePress', dur: 12, fn: liePressPose, face: (p) => ({ shut: 0.35 * (((p * 4) % 1) > 0.45 && ((p * 4) % 1) < 0.85 ? 1 : 0), open: 0.25 * (((p * 4) % 1) > 0.55 && ((p * 4) % 1) < 0.85 ? 1 : 0) }) },
  { name: 'lieSide', dur: 12, fn: lieSidePose },
  { name: 'sleepSide', dur: 9, fn: sleepSidePose, face: () => ({ shut: 1 }) },
  { name: 'sleepBack', dur: 9, fn: sleepBackPose, face: () => ({ shut: 1, open: 0.12 }) },
  { name: 'sprawl', dur: 9, fn: sprawlPose, face: () => ({ shut: 1, open: 0.22 }) },
  // away (plugins/trip): the lids half down and staying there, the jaw a little loose
  { name: 'goneSide', dur: 11, fn: goneSidePose, face: () => ({ shut: 0.5, open: 0.16 }) }, { name: 'goneBack', dur: 11, fn: goneBackPose, face: () => ({ shut: 0.45, open: 0.14 }) },
  { name: 'sitGone', dur: 11, fn: sitGonePose, face: () => ({ shut: 0.6, open: 0.16 }) },
  { name: 'slumpDown', dur: 2.6, fn: slumpDownPose, face: (p) => ({ laid: 1, shut: 0.5 * smooth(0, 0.3, p), open: 0.16 * smooth(0.1, 0.5, p) }) },
  { name: 'getUp', dur: 3.6, fn: getUpPose, face: (p) => ({ laid: 1, shut: 0.5 * (1 - smooth(0.3, 0.9, p)), open: 0.16 * (1 - smooth(0.2, 0.7, p)) }) },
  // the same three on the bare floor or the pavement, laid down by the clip (laidDown): away, out cold, asleep
  { name: 'goneFloor', dur: 11, fn: laidDown(goneSidePose), face: () => ({ laid: 1, shut: 0.5, open: 0.16 }) }, { name: 'outFloor', dur: 9, fn: laidDown(sprawlPose), face: () => ({ laid: 1, shut: 1, open: 0.22 }) },
  { name: 'sleepFloor', dur: 9, fn: laidDown(sleepSidePose), face: () => ({ laid: 1, shut: 1 }) },
  { name: 'wipe', dur: 6, fn: wipePose }, { name: 'guitar', dur: 8, fn: guitarPose }, { name: 'polish', dur: 6, fn: polishPose }, { name: 'stir', dur: 5, fn: stirPose },
  // behind a bar
  { name: 'pour', dur: 6, fn: pourPose }, { name: 'shakeTin', dur: 5, fn: shakeTinPose }, { name: 'tapPull', dur: 6, fn: tapPullPose },
  { name: 'checkBottle', dur: 6, fn: checkBottlePose }, { name: 'slideGlass', dur: 4, fn: slideGlassPose },
  { name: 'rummage', dur: 7, fn: rummagePose }, { name: 'wash', dur: 5, fn: washPose }, { name: 'counter', dur: 10, fn: counterPose }, { name: 'holdBars', dur: 12, fn: holdBarsPose },
  { name: 'fridgeOpen', dur: 1.6, fn: fridgeOpenPose, once: true }, { name: 'fridgeOpenR', dur: 1.6, fn: (p) => mirrored(fridgeOpenPose(p)), once: true },
  { name: 'fridgeLook', dur: 7, fn: fridgeLookPose }, { name: 'fridgeLookR', dur: 7, fn: (p) => mirrored(fridgeLookPose(p)) },
  { name: 'shower', dur: 8, fn: showerPose, face: (p) => ({ shut: held(p, 0.04, 0.4) }) },
  { name: 'count', dur: 8, fn: countPose }, { name: 'write', dur: 8, fn: writePose },
  { name: 'eat', dur: 8, fn: eatPose, face: (p) => ({ open: chewK(p) }) }, { name: 'sitEat', dur: 8, fn: sitOf(eatPose, 12), face: (p) => ({ open: chewK(p) }) },
  { name: 'squatStir', dur: 6, fn: squatStirPose },
  { name: 'laugh', dur: 5, fn: laughPose, face: (p) => ({ open: 0.45 * laughK(p) * (0.7 + 0.3 * Math.sin(14 * TAU * p)) }) },
  { name: 'wireSpark', dur: WIRE_DUR, fn: wireSparkPose, face: wireFace }, { name: 'wireSparkLean', dur: WIRE_DUR, fn: wireSparkLeanPose, face: wireFace },
  { name: 'shrug', dur: 4, fn: shrugPose }, { name: 'cower', dur: 6, fn: cowerPose, face: () => ({ open: 0.2, round: 0.3 }) },
  // a dancer's, each a whole number of beats at the club's 124 bpm, danced in half time (DANCE_HALF): at full time
  // every move was twice as fast as a dancer does it, hands crossing a metre in a beat
  { name: 'dance', dur: 8 * DANCE_HALF, fn: dancePose }, { name: 'poleHold', dur: 16 * DANCE_HALF, fn: poleHoldPose }, { name: 'poleSlide', dur: 16 * DANCE_HALF, fn: poleSlidePose }, { name: 'poleLean', dur: 16 * DANCE_HALF, fn: poleLeanPose }, { name: 'poleHug', dur: 16 * DANCE_HALF, fn: poleHugPose },
  { name: 'poleWalk', dur: 16 * DANCE_HALF, fn: poleWalkPose }, { name: 'poleSpin', dur: 16 * DANCE_HALF, fn: poleSpinPose, face: (p) => ({ air: spinAirOf(SPIN.fireman)(p) }) },
  { name: 'poleChair', dur: 16 * DANCE_HALF, fn: poleChairPose, face: (p) => ({ air: spinAirOf(SPIN.chair)(p) }) }, { name: 'poleClimb', dur: 16 * DANCE_HALF, fn: poleClimbPose, face: (p) => ({ air: climbHigh(p) }) },
  { name: 'poleInvert', dur: 16 * DANCE_HALF, fn: poleInvertPose, face: (p) => ({ air: invertAir(p) }) },
  { name: 'poleKick', dur: 16 * DANCE_HALF, fn: poleKickPose }, { name: 'bodyRoll', dur: 8 * DANCE_HALF, fn: bodyRollPose }, { name: 'hairWhip', dur: 8 * DANCE_HALF, fn: hairWhipPose },
  { name: 'hipCircle', dur: 8 * DANCE_HALF, fn: hipCirclePose }, { name: 'dropLow', dur: 8 * DANCE_HALF, fn: dropLowPose }, { name: 'backArch', dur: 8 * DANCE_HALF, fn: backArchPose },
  { name: 'lookBack', dur: 8 * DANCE_HALF, fn: lookBackPose }, { name: 'shimmy', dur: 4 * DANCE_HALF, fn: shimmyPose }, { name: 'jump', dur: 8 * DANCE_HALF, fn: jumpPose, face: (p) => ({ air: 0.17 * jumpAir(p), open: 0.25 * jumpAir(p) }) }, { name: 'wiggle', dur: 4 * DANCE_HALF, fn: wigglePose },
  { name: 'stepTouch', dur: 4 * DANCE_HALF, fn: stepTouchPose }, { name: 'crowdWave', dur: 4 * DANCE_HALF, fn: crowdWavePose, face: (p) => ({ open: 0.18 * held(p, 0.1, 0.4) + 0.18 * held(p, 0.6, 0.9) }) },
  { name: 'clapAlong', dur: 2 * DANCE_HALF, fn: clapAlongPose, face: (p) => ({ open: 0.22 * clapAt(p) }) },
  { name: 'squeeze', dur: 8 * DANCE_HALF, fn: squeezePose, face: (p) => ({ squeeze: squeezeK(p), round: 0.3 * squeezeK(p) }) }, { name: 'kneelRoll', dur: 16 * DANCE_HALF, fn: kneelRollPose },
  { name: 'tipTake', dur: 2.3, fn: tipTakePose, once: true, face: (p) => ({ round: 0.9 * kissK(p), open: 0.08 * kissK(p) }) },
  { name: 'tipPickUp', dur: 3.0, fn: tipPickUpPose, once: true, face: (p) => ({ open: 0.15 * bump(p, 0.5, 0.15) }) },
  { name: 'tipChest', dur: 2.7, fn: tipChestPose, once: true, face: (p) => ({ round: 0.9 * chestKissK(p), open: 0.08 * chestKissK(p) }) },
  // and the punters': a note held out, and cheering her on
  // a street dealer at his spot: on a wall, and on open ground
  { name: 'dealerLean', dur: DEALER_DUR, fn: dealerLeanPose, face: (p) => ({ shut: 0.6 * bump(p, 11.85 / DEALER_DUR, 0.004) }) },
  { name: 'dealerStand', dur: DEALER_DUR, fn: dealerStandPose, face: (p) => ({ shut: 0.6 * bump(p, 11.85 / DEALER_DUR, 0.004) }) },
  { name: 'tipOffer', dur: 2.6, fn: tipOfferPose, once: true }, { name: 'sitTipOffer', dur: 2.6, fn: sitOf(tipOfferPose, 18), once: true },
  { name: 'fistPump', dur: 4 * DANCE_BEAT, fn: fistPumpPose, face: (p) => ({ open: 0.3 * (bump(p, 0.02, 0.06) + bump(p, 0.52, 0.06)) }) }, { name: 'sitFistPump', dur: 4 * DANCE_BEAT, fn: sitOf(fistPumpPose, 4), face: (p) => ({ open: 0.3 * (bump(p, 0.02, 0.06) + bump(p, 0.52, 0.06)) }) },
  { name: 'nodAlong', dur: 8 * DANCE_BEAT, fn: nodAlongPose }, { name: 'sitNodAlong', dur: 8 * DANCE_BEAT, fn: sitOf(nodAlongPose, 4) },
  { name: 'billWave', dur: 4 * DANCE_BEAT, fn: billWavePose }, { name: 'sitBillWave', dur: 4 * DANCE_BEAT, fn: sitOf(billWavePose, 6) },
  { name: 'undress', dur: 9, fn: undressPose, once: true }, { name: 'strip', dur: 6, fn: stripPose, once: true }, { name: 'redress', dur: 4.5, fn: redressPose, once: true },
  // one garment off, by what it is (client/shared/undress.js)
  { name: 'unCoat', dur: 6, fn: unCoatPose, once: true }, { name: 'unButton', dur: 8, fn: unButtonPose, once: true }, { name: 'unOverhead', dur: 5.5, fn: unOverheadPose, once: true },
  { name: 'unDress', dur: 7.5, fn: unDressPose, once: true }, { name: 'unTrousers', dur: 7.5, fn: unTrousersPose, once: true }, { name: 'unSkirt', dur: 5.5, fn: unSkirtPose, once: true },
  { name: 'unShoes', dur: 6, fn: unShoesPose, once: true }, { name: 'unHose', dur: 8, fn: unHosePose, once: true }, { name: 'unBra', dur: 5.5, fn: unBraPose, once: true },
  { name: 'unPants', dur: 5, fn: unPantsPose, once: true }, { name: 'unHat', dur: 2.8, fn: unHatPose, once: true }, { name: 'unScarf', dur: 4, fn: unScarfPose, once: true },
  { name: 'unGloves', dur: 5, fn: unGlovesPose, once: true }, { name: 'unBelt', dur: 4, fn: unBeltPose, once: true },
  { name: 'shiver', dur: 6, fn: shiverPose },
  { name: 'vatFloat', dur: 11, fn: vatFloatPose, face: () => ({ shut: 1 }) },
  { name: 'cough', dur: 5, fn: coughPose, face: (p) => ({ open: 0.4 * coughK(p) }) }, { name: 'guard', dur: 12, fn: guardPose },
  { name: 'guardScan', dur: 14, fn: guardScanPose }, { name: 'guardEar', dur: 8, fn: guardEarPose }, { name: 'tidy', dur: 9, fn: tidyPose },
  // a show's stage directions, on their feet and in a chair
  { name: 'point', dur: 3, fn: pointPose }, { name: 'sitPoint', dur: 3, fn: sitOf(pointPose) },
  { name: 'handsOut', dur: 6, fn: handsOutPose, once: true },
  // its timing is cine-cam.js ARRIVAL_SHOTS's: 10 s of the shot's own seconds, times ARRIVAL_PACE (1.5)
  { name: 'handsWonder', dur: 15, fn: handsWonderPose, once: true },
  { name: 'handTurn', dur: 3, fn: handTurnPose, once: true },
  { name: 'touchSign', dur: 2.2, fn: touchSignPose, once: true },
  { name: 'latticeJolt', dur: 2.6, fn: latticeJoltPose, once: true, face: (p) => ({ open: 0.7 * joltK(p) + 0.2 * held(p, 0.25, 0.6), shut: 0.8 * joltK(p) }) },
  { name: 'reachTake', dur: 6, fn: reachTakePose, once: true }, { name: 'holdOut', dur: 1, fn: holdOutPose, once: true },
  { name: 'sprayShake', dur: 1.6, fn: sprayShakePose },
  { name: 'liftLid', dur: 2.4, fn: liftLidPose, once: true }, { name: 'climbDown', dur: 1.3, fn: climbDownPose },
  { name: 'sitFloor', dur: 4, fn: sitFloorPose, once: true },
  { name: 'spray', dur: 2.4, fn: sprayPose },
  { name: 'spread', dur: 3.5, fn: spreadPose, face: (p) => ({ open: 0.25 * held(p, 0.12, 0.72) }) }, { name: 'sitSpread', dur: 3.5, fn: sitOf(spreadPose) },
  { name: 'slam', dur: 2.6, fn: slamPose, once: true }, { name: 'sitSlam', dur: 2.6, fn: sitOf(slamPose, 14), once: true },
  // eyes screwed up and teeth set while it's coming up and going on, the breath let out after
  { name: 'shelveCrate', dur: 7, fn: shelveCratePose, once: true, face: (p) => ({ shut: 0.7 * crateStrain(p), open: 0.35 * bump(p, 0.8, 0.04) + 0.15 * crateStrain(p) }) },
  { name: 'holdup', dur: 4, fn: holdupPose }, { name: 'sitHoldup', dur: 4, fn: sitOf(holdupPose) },
  { name: 'flex', dur: 3.5, fn: flexPose, face: (p) => ({ open: 0.15 * held(p, 0.12, 0.76) }) }, { name: 'sitFlex', dur: 3.5, fn: sitOf(flexPose) },
  { name: 'clap', dur: 3, fn: clapPose }, { name: 'sitClap', dur: 3, fn: sitOf(clapPose) },
  { name: 'highFive', dur: 2.4, fn: (p) => highFivePose(p), once: true }, { name: 'highFiveL', dur: 2.4, fn: highFiveLPose, once: true },
  { name: 'fistBump', dur: 2.2, fn: (p) => fistBumpPose(p), once: true }, { name: 'fistBumpL', dur: 2.2, fn: fistBumpLPose, once: true }, { name: 'hug', dur: 6, fn: hugPose },
  { name: 'shake', dur: 3, fn: shakePose, once: true }, { name: 'toast', dur: 5, fn: toastPose },
  // a group of friends at a party (plugins/outings scenes.js); the beat clips are whole beats at the club's tempo
  { name: 'groove', dur: 8 * DANCE_BEAT, fn: groovePose }, { name: 'toastUp', dur: 6, fn: toastUpPose, face: (p) => ({ open: 0.3 * bump(p, 0.3, 0.04) }) },
  { name: 'huddle', dur: 7, fn: huddlePose }, { name: 'chug', dur: 6, fn: chugPose, face: (p) => ({ open: 0.45 * bump(p, 0.9, 0.04), shut: 0.6 * smooth(0.2, 0.7, p) * chugK(p) }) },
  { name: 'chant', dur: 4 * DANCE_BEAT, fn: chantPose, face: (p) => ({ open: 0.4 * onBeat(p, 4, 6) }) },
  { name: 'pointLaugh', dur: 5, fn: pointLaughPose, face: (p) => ({ open: 0.45 * pointLaughK(p) * (0.7 + 0.3 * Math.sin(14 * TAU * p)), shut: 0.5 * pointLaughK(p) }) },
  { name: 'canoodle', dur: 9, fn: canoodlePose, face: () => ({ shut: 0.5 }) },
  { name: 'swaySing', dur: 8 * DANCE_BEAT, fn: swaySingPose, face: (p) => ({ open: 0.2 + 0.25 * swayBelt(p), round: 0.3 }) },
  { name: 'reach', dur: 3, fn: reachPose }, { name: 'sitReach', dur: 3, fn: sitOf(reachPose, 18) },
  { name: 'stare', dur: 8, fn: starePose }, { name: 'sitStare', dur: 8, fn: sitStarePose },
  { name: 'wink', dur: 2, fn: winkPose, face: (p) => ({ shut: winkK(p) }) }, { name: 'sitWink', dur: 2, fn: sitOf(winkPose), face: (p) => ({ shut: winkK(p) }) },
  { name: 'leanIn', dur: 4, fn: leanInPose },
  { name: 'stumble', dur: 2.8, fn: stumblePose, once: true, face: (p) => ({ open: 0.3 * held(p, 0.05, 0.5), round: 0.5 }) },
  { name: 'retch', dur: 4.2, fn: retchPose, once: true, face: (p) => ({ open: 0.6 * retchHeave(p), shut: 0.6 * retchK(p) }) },
  { name: 'sitRetch', dur: 4.2, fn: sitOf(retchPose, 20), once: true, face: (p) => ({ open: 0.6 * retchHeave(p), shut: 0.6 * retchK(p) }) },
  { name: 'sway', dur: 3.6, fn: drunkSwayPose, face: () => ({ shut: 0.35 }) }, { name: 'sitSway', dur: 3.6, fn: sitOf(drunkSwayPose), face: () => ({ shut: 0.35 }) },
  { name: 'tossKit', dur: 2.4, fn: tossPose, once: true }, { name: 'giveSheet', dur: 1, fn: holdOutPose, once: true },
  { name: 'toss', dur: 2.4, fn: tossPose, once: true }, { name: 'sitToss', dur: 2.4, fn: sitOf(tossPose), once: true },
  // at a card table
  { name: 'knock', dur: 7, fn: knockPose },
  { name: 'sitRap', dur: 1.8, fn: sitRapPose, once: true }, { name: 'sitMuck', dur: 2, fn: sitMuckPose, once: true },
  { name: 'sitChips', dur: 2.2, fn: sitChipsPose, once: true },
  { name: 'deal', dur: 2.4, fn: dealPose }, { name: 'sitDeal', dur: 2.4, fn: sitOf(dealPose, 10) },
  { name: 'adjust', dur: 4, fn: adjustPose }, { name: 'sitAdjust', dur: 4, fn: sitOf(adjustPose) },
  // more to idle at, on their feet and in a chair
  { name: 'idleRock', dur: 10, fn: rockPose }, { name: 'idleRub', dur: 10, fn: rubFacePose, face: (p) => ({ shut: rubK(p) }) },
  { name: 'idleKnuckles', dur: 10, fn: knucklesPose }, { name: 'idleRoll', dur: 10, fn: rollPose }, { name: 'idleTap', dur: 6, fn: tapPose },
  { name: 'pickUp', dur: 5, fn: pickUpPose }, { name: 'toeTouch', dur: 6, fn: toeTouchPose }, { name: 'squats', dur: 6, fn: squatsPose },
  { name: 'sitStretch', dur: 10, fn: sitOf(stretchPose, -4) }, { name: 'sitYawn', dur: 10, fn: sitOf(yawnPose, 2), face: (p) => ({ open: yawnK(p), shut: yawnK(p) }) },
  { name: 'sitScratch', dur: 10, fn: sitOf(scratchPose) }, { name: 'sitNeck', dur: 10, fn: sitOf(neckPose) }, { name: 'sitWatch', dur: 10, fn: sitOf(watchPose) },
  { name: 'sitRub', dur: 10, fn: sitOf(rubFacePose, 12), face: (p) => ({ shut: rubK(p) }) },
  // a room too cold, and too hot
  { name: 'coldRub', dur: 6, fn: coldRubPose }, { name: 'coldBlow', dur: 7, fn: coldBlowPose, face: (p) => ({ open: 0.2 * puffK(p), round: 0.8 }) },
  { name: 'coldStamp', dur: 5, fn: coldStampPose },
  { name: 'sitShiver', dur: 6, fn: sitOf(shiverPose, 14) }, { name: 'sitColdRub', dur: 6, fn: sitOf(coldRubPose, 12) },
  { name: 'sitBlow', dur: 7, fn: sitOf(coldBlowPose, 14), face: (p) => ({ open: 0.2 * puffK(p), round: 0.8 }) },
  { name: 'hotFan', dur: 6, fn: hotFanPose }, { name: 'hotBrow', dur: 6, fn: hotBrowPose }, { name: 'hotTug', dur: 6, fn: hotTugPose },
  { name: 'hotSag', dur: 8, fn: hotSagPose, face: (p) => ({ open: 0.22 * sagK(p), round: 0.6 }) },
  { name: 'sitFan', dur: 6, fn: sitOf(hotFanPose, -2) }, { name: 'sitBrow', dur: 6, fn: sitOf(hotBrowPose, 4) }, { name: 'sitTug', dur: 6, fn: sitOf(hotTugPose, 2) },
];
// A heavy blow taken (docs/proposals/animation-blending.md "Hit reactions"): rocked back off the guard, the back foot
// goes a step back to catch the weight, the body sinks onto it, and the foot steps back up into the guard where it
// was, so the clip ends where the guard is. Only the step: which way the blow went and what it hit are the layer
// stack's (actor-layers.js reactAt), laid on over this.
function hitStepPose(p) {
  const P = newPose(), knock = env(p, 0.0, 0.1, 0.75), mix = (a, b, k) => a + (b - a) * k;
  // the back foot: up and back (0.06 to 0.3), down and loaded (to 0.56), up and forward again (0.6 to 0.86)
  const away = smooth(0.04, 0.26, p) * (1 - smooth(0.6, 0.84, p));
  const arc = (a, b) => (p > a && p < b ? Math.sin(Math.PI * (p - a) / (b - a)) : 0);
  const lift = 0.05 * arc(0.04, 0.26) + 0.04 * arc(0.6, 0.84);
  let w = mix(0.42, 0.88, smooth(0.0, 0.05, p));
  w = mix(w, 0.32, smooth(0.25, 0.4, p));
  w = mix(w, 0.86, smooth(0.44, 0.6, p));
  w = mix(w, 0.42, smooth(0.84, 0.97, p));
  const sinkK = env(p, 0.24, 0.38, 0.6);
  setR(P, 'pelvis', (2 - 5 * knock) * DEG, -16 * DEG, -2 * DEG);
  // (the hips only half over whichever foot holds them: they're on their way back, not stood over the front foot)
  plant(P, { L: GUARD_FEET.L, R: { ...GUARD_FEET.R, z: GUARD_FEET.R.z - 0.24 * away, heel: 14 * arc(0.04, 0.26) + 10 * arc(0.6, 0.84), lift } },
    { weight: w, shift: 0.5, sink: 0.07 + 0.04 * sinkK, dz: -0.05 * knock });
  setR(P, 'spine', (6 - 12 * knock + 6 * sinkK) * DEG, -6 * DEG, 2 * DEG);
  setR(P, 'chest', (5 - 8 * knock + 4 * sinkK) * DEG, -8 * DEG, 0);
  setR(P, 'neck', (10 - 8 * knock) * DEG, 14 * DEG, 0);
  setR(P, 'head', (8 - 10 * knock) * DEG, 6 * DEG, -3 * DEG);
  // the guard thrown open for balance, and brought back up as the feet come back under
  armAt(P, 'L', armMix(GUARD_ARM.L, [-24, -40, 0.7, -50, 6], knock));
  armAt(P, 'R', armMix(GUARD_ARM.R, [-20, 46, -0.8, -60, 6], knock));
  return P;
}
ROOM_CLIPS.push({ name: 'hitStep', dur: 1.5, fn: hitStepPose, once: true });
// a jump, standing and off a run (actor-jump.js): played by how far through it you are, never by the clock
ROOM_CLIPS.push(...(leaps = leapClips({ newPose, setR, arm, plant, mirrored, B, DEG })));
// What somebody does with nothing to do, as [clip, how often]: gl/room-people.js gives them one for each
// slot of ten seconds or so, off their id and the clock.
export const ACTOR_IDLES = {
  stand: [['idle', 5], ['idleShift', 2], ['idleLook', 2], ['idleHip', 1.5], ['idleHipR', 1.5], ['idlePockets', 2], ['idleBehind', 1], ['wait', 1.5], ['listen', 1],
    ['idleScratch', 0.7], ['idleNeck', 0.7], ['idleWatch', 0.7], ['idleStretch', 0.4], ['idleYawn', 0.4], ['idleSigh', 0.7],
    ['idleRock', 1.2], ['idleTap', 0.8], ['idleRoll', 0.6], ['idleRub', 0.5], ['idleKnuckles', 0.5],
    ['idleHips', 1.2], ['idleSway', 1.5], ['idleClasp', 1.2], ['idleLookUp', 0.7], ['idleSwing', 0.6], ['idleShrug', 0.4], ['idleCough', 0.4], ['idleWipe', 0.4], ['idleCollar', 0.5], ...MOOD_IDLES.stand],
  sit: [['sitRest', 4], ['sitSprawl', 1.5], ['sitBack', 2.5], ['sitCross', 2], ['sitCrossR', 2], ['sitAnkles', 1.5], ['sitTuck', 1], ['sitClasp', 1], ['sitLean', 0.8], ['sitFold', 1.5], ['sitPhone', 1], ['sitRead', 0.6],
    ['sitScratch', 0.5], ['sitNeck', 0.5], ['sitWatch', 0.5], ['sitStretch', 0.4], ['sitYawn', 0.4], ['sitRub', 0.4], ...MOOD_IDLES.sit],
  // with a table over their knees (gl/room-people.js atTable): nothing that brings a leg up, which went through the top
  sitTable: [['sitRest', 4], ['sitAnkles', 2], ['sitTuck', 1.5], ['sitClasp', 1.5], ['sitLean', 1], ['sitFold', 2],
    ['sitScratch', 0.5], ['sitNeck', 0.5], ['sitWatch', 0.5], ['sitYawn', 0.3], ['sitRub', 0.4]],
  // at a chessboard: their hands are resting on it (gl/figure-rest.js), so only the clips that leave them free. A
  // scratch, a yawn or a look at the watch took a hand out over the men on its way
  sitBoard: [['sitRest', 5], ['sitAnkles', 2.5], ['sitTuck', 2], ['sitLean', 1]],
  // on a sofa or an armchair (gl/room-people.js HOME_SEAT): the same, and the things people do at home
  sitHome: [['sitRest', 3], ['sitSprawl', 1.5], ['sitBack', 2], ['sitCross', 2], ['sitCrossR', 2], ['sitAnkles', 2], ['sitTuck', 1], ['sitPhone', 1.5], ['sitScroll', 1],
    ['sitMug', 2], ['sitCan', 1.5], ['sitBook', 1.5], ['sitRemote', 2], ['sitGame', 1.2], ['sitFold', 1], ['sitYawn', 0.4], ['sitStretch', 0.4]],
  lieHome: [['lieBack', 3], ['lieArm', 2], ['liePhone', 2], ['lieSide', 2], ['lieBook', 2]],
  // a room past room temperature, mild and then harsh (client/shared/comfort.js feelBand): gl/room-people.js
  // gives somebody one of these in place of their own for some of their slots, more of them the worse it is
  cool: [['coldRub', 3], ['wait', 2], ['coldBlow', 1], ['shiver', 0.5]],
  cold: [['shiver', 3], ['coldStamp', 2], ['coldBlow', 2], ['coldRub', 1.5]],
  sitCool: [['sitFold', 2], ['sitColdRub', 2], ['sitBlow', 1]],
  sitCold: [['sitShiver', 3], ['sitBlow', 1.5], ['sitColdRub', 1.5]],
  warm: [['hotFan', 2], ['hotTug', 2], ['hotBrow', 1], ['idleSigh', 1]],
  hot: [['hotFan', 2.5], ['hotBrow', 2.5], ['hotSag', 2], ['hotTug', 1.5]],
  sitWarm: [['sitFan', 2], ['sitTug', 1.5], ['sitBack', 1]],
  sitHot: [['sitFan', 3], ['sitBrow', 2], ['sitBack', 1.5], ['sitTug', 1]],
  // lying down awake, asleep, and out cold
  lie: [['lieBack', 4], ['lieArm', 2], ['liePhone', 2], ['lieSide', 2]],
  sleep: [['sleepSide', 3], ['sleepBack', 2]],
  out: [['sprawl', 1]],
  // asleep or out cold in a chair, with nowhere to lie
  sitSleep: [['sitDoze', 1]], sitOut: [['sitSlump', 1]],
  // their mind somewhere else (plugins/trip): on a bed, and in a chair. On the floor it's goneSide, told (oneworld-people.js)
  away: [['goneBack', 1]], sitAway: [['sitGone', 1]],
  // at work: behind a bar, behind a shop counter, on guard; and somebody living rough
  bar: [['wipe', 2.5], ['polish', 2.5], ['pour', 2], ['tapPull', 1.5], ['shakeTin', 1.2], ['checkBottle', 0.8], ['slideGlass', 0.8], ['counter', 2], ['idle', 1.5], ['wait', 1], ['idleLook', 1], ['count', 0.5]],
  shop: [['counter', 3], ['idle', 2], ['tidy', 2], ['count', 1.5], ['write', 1.5], ['wait', 1.5], ['idleWatch', 1], ['idleLook', 1], ['idleBehind', 1]],
  // a dancer on shift: at her pole, or working the floor where there isn't one
  pole: [['poleHold', 3], ['poleLean', 2.5], ['poleSlide', 2.5], ['poleHug', 2], ['poleKick', 1.5], ['poleWalk', 2], ['poleSpin', 1.5], ['poleChair', 1], ['poleClimb', 1], ['poleInvert', 0.8], ['dance', 1], ['stepTouch', 1.2], ['clapAlong', 0.8], ['crowdWave', 0.8], ['bodyRoll', 1], ['backArch', 1], ['hairWhip', 0.5], ['clubGroove', 1.2], ['clubSway', 1], ['clubHeels', 0.8]],
  // (each dancer draws these by their own liking, gl/room-people.js idlePlanOwn, so no two dance the same set)
  floorwork: [['clubSide', 2.2], ['clubRock', 1.8], ['clubVine', 1.5], ['clubGroove', 2], ['clubSway', 1], ['clubMarch', 0.9], ['clubHeels', 1.2], ['clubSquare', 1.2], ['clubCharleston', 1], ['clubShuffle', 1.2], ['clubTurn', 1.3],
    ['stepTouch', 1], ['dance', 2.5], ['clapAlong', 0.6], ['crowdWave', 0.6], ['jump', 0.5], ['bodyRoll', 0.6], ['lookBack', 0.4], ['backArch', 0.3], ['hairWhip', 0.4]],
  // half undressed or more (plugins/roomstage `peel`): no standing about, more of the big moves
  poleHot: [['poleLean', 3], ['poleSlide', 3], ['poleHug', 3], ['poleKick', 2], ['poleWalk', 1.5], ['poleSpin', 2], ['poleChair', 1.5], ['poleClimb', 1.5], ['poleInvert', 1.5], ['poleHold', 1.5], ['squeeze', 1.5], ['wiggle', 1.2], ['bodyRoll', 1.5], ['dropLow', 1], ['backArch', 1], ['hairWhip', 1]],
  floorHot: [['wiggle', 2.5], ['squeeze', 2.5], ['jump', 1.5], ['bodyRoll', 3], ['dropLow', 2.5], ['hipCircle', 2], ['hairWhip', 2], ['kneelRoll', 2], ['dance', 2], ['lookBack', 1.5], ['backArch', 1.5]],
  // somebody in the room watching a dancer (plugins/roomstage `punter`): looking, clapping, a note in the air
  punter: [['clubPunter', 3], ['clubPunterSide', 1.6], ['nodAlong', 2.5], ['stare', 1], ['clap', 1.2], ['fistPump', 0.8], ['billWave', 0.8], ['leanIn', 1], ['idleHip', 0.8], ['idle', 0.6], ['wink', 0.5]],
  sitPunter: [['sitNodAlong', 2], ['sitStare', 2], ['sitBack', 2], ['sitClap', 1.5], ['sitFistPump', 1], ['sitBillWave', 1], ['sitLean', 1], ['sitDrink', 1], ['sitWink', 0.5]],
  // a machine (flags.figure.manner): squared up and still, nothing a person does to pass the time
  machine: [['machine', 4], ['machineLook', 2], ['dominant', 1]],
  guard: [['guard', 4], ['guardScan', 2.5], ['guardEar', 1], ['wait', 1.5], ['idleBehind', 2], ['idleLook', 1], ['idle', 1]],
  rough: [['idle', 3], ['shiver', 1.5], ['idleScratch', 1.5], ['cough', 1], ['idleNeck', 1], ['wait', 1], ['idleSigh', 1]],
  // stood with their back to a wall near enough to lean on (gl/room-touch.js): leant on it, stood LEAN.wall off it
  wall: [['leanWall', 1]],
  // stood at a bar or a counter with nothing to do (gl/room-touch.js): mostly the clips that leave the hands free to rest
  // on its top (room-touch.js FREE), and now and then one that takes a hand off it
  atBar: [['idle', 4], ['idleShift', 2], ['idleLook', 3], ['listen', 2], ['idleSway', 1], ['idleSigh', 0.7], ['idleRock', 0.6], ['idleLookUp', 0.4],
    ['idleScratch', 0.5], ['idleWatch', 0.5], ['idleNeck', 0.5], ['idleCough', 0.3]],
};
// How long one of those is held before the next: a sleeper turns over now and then, not every ten seconds.
// A dancer's is sixteen bars at her pole and eight on the floor, so every clip of hers plays a whole number of times in it
// (gl/room-people.js starts it on a bar), and so is a punter's on their feet.
// A punter's in a chair is five bars, the claps and fist pumps of four beats each played whole in it.
// THE MOCAP SWITCH (actor-mocap.js): on, the plain `idle` in these lists is the captured idles and the ordinary walk is
// the captured walk, with the runs and moods (setMocap below turns it on, as the game ships); off, everything is as
// authored. Returns whether it's on; no argument just asks.
export const actorMocap = (on) => (on === undefined ? MOCAP.on : setMocap(on, ACTOR_IDLES));
// How much of the captured dance's movement each hand-written move takes (actor-dance.js groove). Not the ones in the air, whose
// hips are the pole's, nor the jumps; on her knees only the back moves.
const GROOVE = {
  dance: { k: 0.5 }, stepTouch: { k: 0.35 }, clapAlong: { k: 0.5 }, crowdWave: { k: 0.5 }, bodyRoll: { k: 0.3 }, hairWhip: { k: 0.3 }, hipCircle: { k: 0.35 }, dropLow: { k: 0.3 },
  backArch: { k: 0.45 }, lookBack: { k: 0.45 }, shimmy: { k: 0.35 }, wiggle: { k: 0.25 }, squeeze: { k: 0.25 }, kneelRoll: { k: 0.35, hips: false },
  poleHold: { k: 0.4 }, poleLean: { k: 0.25 }, poleSlide: { k: 0.3 }, poleHug: { k: 0.2 }, poleKick: { k: 0.3 },
};
if (typeof globalThis !== 'undefined') globalThis.__mocap = actorMocap;
export const ACTOR_IDLE_SLOT = { sleep: 45, out: 60, lie: 20, sitSleep: 30, sitOut: 60, pole: 64 * DANCE_BEAT, floorwork: 32 * DANCE_BEAT, poleHot: 64 * DANCE_BEAT, floorHot: 64 * DANCE_BEAT, punter: 32 * DANCE_BEAT, sitPunter: 20 * DANCE_BEAT };
// The lists that keep the beat: their slots start on a bar, not anywhere off the id, and play off the music's beat when
// there's music (gl/room-people.js danceTime)
export const ACTOR_ON_BEAT = new Set(['pole', 'floorwork', 'poleHot', 'floorHot', 'punter', 'sitPunter']);
// What a body does when an emote line says it's doing something (client/shared/npc-acts.js names the act),
// by how it is: on its feet, sitting, lying. Missing means it carries on as it was.
export const ACTOR_ACTS = {
  rap: { sit: 'sitRap' }, muck: { stand: 'toss', sit: 'sitMuck' }, chips: { stand: 'reach', sit: 'sitChips' }, deal: { stand: 'deal', sit: 'sitDeal' },
  smoke: { stand: 'smoke', sit: 'sitSmoke' }, phone: { stand: 'phone', sit: 'sitPhone', lie: 'liePhone' },
  read: { stand: 'phone', sit: 'sitRead', lie: 'liePhone' }, drink: { stand: 'drink', sit: 'sitDrink' },
  eat: { stand: 'eat', sit: 'sitEat' }, wipe: { stand: 'wipe' }, guitar: { stand: 'guitar' }, polish: { stand: 'polish' }, stir: { stand: 'stir' },
  pour: { stand: 'pour', sit: 'sitPour' }, mix: { stand: 'shakeTin' }, pint: { stand: 'tapPull' }, slide: { stand: 'slideGlass' }, eye: { stand: 'checkBottle' },
  rummage: { stand: 'rummage' }, wash: { stand: 'wash' }, lean: { stand: 'counter', sit: 'sitLean' }, count: { stand: 'count' },
  write: { stand: 'write', sit: 'sitRead' }, laugh: { stand: 'laugh', sit: 'sitBack' }, shrug: { stand: 'shrug' },
  cower: { stand: 'cower' }, dance: { stand: 'dance' }, undress: { stand: 'undress' }, strip: { stand: 'strip' }, redress: { stand: 'redress' }, shiver: { stand: 'shiver', sit: 'sitShiver' }, cough: { stand: 'cough' },
  blow: { stand: 'coldBlow', sit: 'sitBlow' }, swelter: { stand: 'hotFan', sit: 'sitFan' }, brow: { stand: 'hotBrow', sit: 'sitBrow' }, tug: { stand: 'hotTug', sit: 'sitTug' },
  stoop: { stand: 'pickUp' }, exercise: { stand: 'squats' }, press: { lie: 'liePress' }, rub: { stand: 'idleRub', sit: 'sitRub' }, knuckles: { stand: 'idleKnuckles', sit: 'sitClasp' },
  rock: { stand: 'idleRock' }, tap: { stand: 'idleTap', sit: 'sitClasp' }, roll: { stand: 'idleRoll', sit: 'sitNeck' },
  fold: { stand: 'wait', sit: 'sitFold' }, yawn: { stand: 'idleYawn', sit: 'sitBack' }, stretch: { stand: 'idleStretch', sit: 'sitBack' },
  sigh: { stand: 'idleSigh', sit: 'sitBack', lie: 'lieArm' }, scratch: { stand: 'idleScratch' }, look: { stand: 'idleLook', sit: 'sitRest', lie: 'lieBack' },
  time: { stand: 'idleWatch' }, wave: { stand: 'wave' }, nod: { stand: 'listen', sit: 'sitClasp' }, wait: { stand: 'wait', sit: 'sitClasp' },
  doze: { sit: 'sitDoze', lie: 'sleepSide' },
  point: { stand: 'point', sit: 'sitPoint' }, spread: { stand: 'spread', sit: 'sitSpread' }, slam: { stand: 'slam', sit: 'sitSlam' },
  holdup: { stand: 'holdup', sit: 'sitHoldup' }, shelve: { stand: 'shelveCrate' }, flex: { stand: 'flex', sit: 'sitFlex' }, clap: { stand: 'clap', sit: 'sitClap' },
  reach: { stand: 'reach', sit: 'sitReach' }, grab: { stand: 'reach', sit: 'sitReach' }, stare: { stand: 'stare', sit: 'sitStare', lie: 'lieBack' },
  lens: { stand: 'stare', sit: 'sitStare' }, wink: { stand: 'wink', sit: 'sitWink' }, leanin: { stand: 'leanIn', sit: 'sitLean' },
  stumble: { stand: 'stumble' }, retch: { stand: 'retch', sit: 'sitRetch' }, sway: { stand: 'sway', sit: 'sitSway' },
  punch: { stand: 'atkSwing' }, reel: { stand: 'hit' }, squareup: { stand: 'threat' }, toss: { stand: 'toss', sit: 'sitToss' }, adjust: { stand: 'adjust', sit: 'sitAdjust' },
  slouch: { stand: 'counter', sit: 'sitBar' }, barsmoke: { stand: 'smoke', sit: 'sitBarSmoke' }, brace: { stand: 'guard' }, enter: { stand: 'idleLook', sit: 'sitRest' },
  ...MOOD_ACTS,
};
// A man's seat: the same clip on his set of legs (SEAT_WIDE): knees out over his feet with the toes pointing out,
// or the ankle up on the knee where she'd cross her legs. What the clip did to the shins and feet on top of its set
// (a heel tapping) is kept. gl/room-people.js plays '<clip>Wide' for a man. Driving and sprawled legs are left as
// they are, and so is any clip that didn't sit on a set.
const WIDE_SKIP = /^sit(Drive|Sprawl)/;
function wideKnees(P) {
  const to = SEAT_WIDE[P.legs], from = LEG_R[P.legs];
  if (!to || !from) return P;
  const keep = LEG_BONES.map((b, j) => [0, 1, 2].map((k) => P.r[B[b] * 3 + k] - from[j][k]));
  seatLegs(P, to);
  LEG_BONES.forEach((b, j) => { if (!b.startsWith('thigh')) for (let k = 0; k < 3; k++) P.r[B[b] * 3 + k] += keep[j][k]; });
  return P;
}
// Sitting down and standing up (actor-seat.js): the move laid on a seated pose, which gl/room-people.js runs in a body's
// `post` hook; `actorSeatMove.stand` is where it stands them, in the seat's frame
export const actorSeatMove = seater({ fk: fkLegs, B, plant, replant, newPose, armTo, feet: IDLE_FEET, sole: figureSole(), toe: BONES[B.toeL][2], ankle: REST[B.footL][1] });
// How somebody's sat (actor-seat.js ATTITUDES): their own legs, hips and lean laid on a seated clip's pose
export const actorSitAttitude = attituder({ fk: fkLegs, B, replant, seatLeg, arm, armTo, rest: () => sitting(-4), sole: figureSole(), toe: BONES[B.toeL][2], ankle: REST[B.footL][1] });
// How somebody's sat on a bar stool, and their turn on it (actor-stool.js)
export const actorStool = stooler({ fk: fkLegs, B, replant, legTo, footTo, ankleAt, zeroR, rest: () => sitting(-4), sole: figureSole(), toe: BONES[B.toeL][2], ankle: REST[B.footL][1] });
// How somebody's stood (actor-stand.js STANCES): their own feet, hips and shoulders under a standing clip's arms
export const actorStand = stander({ fk, B, plant, clipPose: (name, p) => { const c = ROOM_CLIPS.find((q) => q.name === name) || CLIPS.find((q) => q.name === name); return c ? { P: c.fn(p), mocap: !!c.mocap || /^idleMocap/.test(name) } : null; } });
// Up and down a flight (actor-stairs.js): the feet on its treads under a gait's own arms. `calm` is the middle of that
// gait's arm swing, which a stair takes a share of the swing back to.
const _climb = climber({ fk: fkLegs, B, setR, zeroR, legTo, footTo, ankleAt, LEG, BALL }), _calm = new Map();
function calmOf(name) {
  let m = _calm.get(name);
  if (m) return m;
  const c = clipNamed(name), n = 8;
  m = ['uarmL', 'farmL', 'uarmR', 'farmR'].map((b) => [B[b], [0, 0, 0]]);
  for (let i = 0; i < n; i++) { const P = c.fn(i / n); for (const [b, v] of m) for (let k = 0; k < 3; k++) v[k] += P.r[b * 3 + k] / n; }
  _calm.set(name, m);
  return m;
}
export const actorClimb = (P, q, gait) => _climb(P, { ...q, calm: calmOf(gait) });
// ROOM's gaits (actor-gait.js): walks solved by IK from where the feet go, each with its own stride
ROOM_CLIPS.push(...gaitClips({ newPose, setR, zeroR, fk: fkLegs, B, BONES, REST, bump, smooth, TAU, DEG, aimFoot }));
// panic, and more to idle at (actor-moods.js); its seated ones are already sitOf's, so they get their Wide below
ROOM_CLIPS.push(...moodClips({ stance, arm, setR, held, bump, smooth, TAU, DEG, sitOf, plant, feet: IDLE_FEET, poses: { pockets: pocketsPose, wait: waitPose } }));
// moments through the day (actor-moments.js, client/shared/npc-day.js): gl/room-people.js plays one in an idle slot
ROOM_CLIPS.push(...momentClips({ stance, arm, setR, held, bump, smooth, TAU, DEG, sitOf, plant, feet: IDLE_FEET }));
// on and off a hover bike, in and out of a hover car, and the fall and the parachute (actor-rides.js)
ROOM_CLIPS.push(...rideClips({ newPose, stance, arm, setR, zeroR, fk, B, plant, legTo, footTo, ankleAt, smooth, bump, TAU, DEG }));
// motion-captured clips (actor-mocap.js, baked by scripts/mocap/bake.mjs): always there by name, and on, played in place of
// the plain idle and every hand-written gait that has a captured one. __mocap(false) in the console turns that off (the
// crowd's baked run stays the captured one).
ROOM_CLIPS.push(...mocapClips({ newPose, plant, B, setR, zeroR, fk: fkLegs, legTo, footTo, ankleAt, LEG, BALL }));
// CAPTURED DANCES (actor-dance.js, mocap-dances.js): a dancer's own clips off motion capture, on the floor and at her pole, and a
// share of one's movement laid on every hand-written move of hers. DANCE_FROM puts them in the dancers' lists with the switch.
{
  const D = dancer({ newPose, plant, replant, B, BONES, fk, setR, zeroR }), of = new Map(MOCAP_DANCES.map((c) => [c.name, { ...c, read: danceReader(c) }]));
  const add = (name, from, o) => { const c = of.get(from); ROOM_CLIPS.push({ name, dur: c.beats * DANCE_BEAT, mocap: true, fn: D.captured(c.read, o) }); };
  for (const n of of.keys()) add(n, n);
  // a step back from the pole, the right hand on it and staying there (high, beside her head: lower, her forearm
  // crosses her face)
  add('poleSway', 'danceSway', { near: 0.6, z: -0.12, hand: [-0.03, 1.75, 0.2] });
  add('poleGroove', 'danceReach', { near: 0.7, z: -0.12, hand: [-0.03, 1.67, 0.2] });
  const sway = of.get('danceSway');
  for (const [n, o] of Object.entries(GROOVE)) {
    const c = ROOM_CLIPS.find((x) => x.name === n), f = c.fn;
    c.fn = D.groove(f, Math.round(c.dur / DANCE_BEAT), sway.read, sway.beats, /^pole/.test(n) ? { ...o, pole: POLE } : o);
  }
}
// CLUB DANCING (actor-club.js): steps, arms and a body on the beat, put together off each dancer's id
const CLUB_CLIPS = clubClips({ newPose, plant, setR, fk, B, LEG, HIP: BONES[B.thighL][2][0], reachArm: dancer({ newPose, plant, replant, B, BONES, fk, setR, zeroR }).reachArm }, DANCE_BEAT);
ROOM_CLIPS.push(...CLUB_CLIPS);
clubStep = CLUB_CLIPS.find((c) => c.name === 'clubSide').fn;
setMocap(true, ACTOR_IDLES);
runGait = ROOM_CLIPS.find((c) => c.name === (GAIT_ALIAS[RUN_GAIT] || RUN_GAIT));
for (const c of ROOM_CLIPS.slice()) {
  if (c.name.startsWith('sit') && !WIDE_SKIP.test(c.name)) ROOM_CLIPS.push({ ...c, name: c.name + 'Wide', fn: (p) => wideKnees(c.fn(p)) });
}
// what each pole clip means to have on the pole (POLE_TOUCH), on the clip itself
for (const c of ROOM_CLIPS) if (POLE_TOUCH[c.name]) c.touch = POLE_TOUCH[c.name];
// (poleSway and poleGroove already have theirs steadied: actor-dance.js captured)
// A dancer keeps her head steadier than her body so she can hold your eye (gl/room-people.js lookAround turns it to
// you): the neck and head move a third as much as the clip has them. The hair whip and the look back keep theirs,
// since the head is what those moves are.
const DANCER_CALM = new Set(['dance', 'poleWalk', 'poleSpin', 'poleChair', 'poleClimb', 'poleInvert', 'poleHold', 'poleSlide', 'poleLean', 'poleHug', 'poleKick', 'bodyRoll', 'hipCircle', 'dropLow', 'backArch', 'shimmy', 'jump', 'wiggle', 'squeeze', 'kneelRoll']);
const CALM_HEAD = 0.35;
for (const c of ROOM_CLIPS) if (DANCER_CALM.has(c.name)) {
  const f = c.fn;
  c.fn = (p) => { const P = f(p); for (const b of ['neck', 'head']) for (let k = 0; k < 3; k++) P.r[B[b] * 3 + k] *= CALM_HEAD; return P; };
}
// EDITS (docs/proposals/clip-lab.md): the Clip Lab's keys, marks and timing laid over a clip, whatever it's made of. Last of
// all, because a clip made from another (a man's seat, the street's run) calls that one's `fn` as it plays, so it takes
// that one's edit too. The clip as it was stays on it (`raw`), so taking an edit off is exact.
const EDIT_RIG = { B, replant: (P, was, sides, moves) => replant(P, was, sides, moves) };
const clipFor = (name) => CLIPS.find((c) => c.name === name) || ROOM_CLIPS.find((c) => c.name === name) || null;
const _smeared = new Map();
export function actorClipEdit(name, doc = null) {
  const c = clipFor(name);
  if (!c) return false;
  c.raw ||= { fn: c.fn, dirFn: c.dirFn, dur: c.dur };
  c.edit = doc;
  if (doc?.smears?.length) _smeared.set(name, c); else _smeared.delete(name);
  strikeEdit(name, doc);
  c.fn = doc ? layClip(c.raw.fn, doc, strikeMarks(name), EDIT_RIG) : c.raw.fn;
  // the same on a gait walked another way or at another stride, or it came and went with their speed
  if (c.raw.dirFn) {
    let a = 0, sk = 1, by = null;
    const arm = { uarmL: 'armL', farmL: 'armL', uarmR: 'armR', farmR: 'armR' }, gain = (n) => (by && arm[n] ? by.style[arm[n]] ?? 1 : 1);
    const laid = doc ? layClip((p) => c.raw.dirFn(p, a, sk, by), doc, strikeMarks(name), { ...EDIT_RIG, gain }) : null;
    c.dirFn = laid ? (p, way = 0, k = 1, who = null) => { a = way; sk = k; by = who; return laid(p); } : c.raw.dirFn;
  }
  c.dur = doc?.dur && !c.walk ? doc.dur : c.raw.dur;
  for (const list of [ACTOR_CLIPS, ACTOR_ROOM_CLIPS]) { const e = list.find((x) => x.name === name); if (e) e.dur = c.dur; }
  // what's been worked out from the clip before: the comic timing's table and a walk's travel
  for (const k of [..._toon.keys()]) if (k.startsWith(name + '|')) _toon.delete(k);
  if (c.walk && !c.of) { delete c.surge; delete c.stride; delete c.dirs; }
  return true;
}
// What the Clip Lab and the bake need to know of a clip: null if there's none of that name.
export function actorClipInfo(name) {
  const c = clipFor(name);
  return c ? { name, exists: true, walk: !!c.walk, once: !!c.once, mocap: !!c.mocap, fly: !!c.fly, strideK: c.strideK || STRIDE_K, dur: c.dur, dur0: c.raw?.dur ?? c.dur, marks: strikeMarks(name), edit: c.edit || null, raw: c.raw?.fn || c.fn, fn: c.fn } : null;
}
// The smears on the drawing a clip is at, for somebody drawn `hz` drawings a second.
// (asked of everybody every frame, so it looks only among the few clips that have one)
export const actorSmears = (name, ph, hz) => { const c = _smeared.get(name); return c ? smearsAt(c.edit, strikeMarks(name), ph, 1 / (hz * (c.dur || 1))) : null; };
export const ACTOR_ROOM_CLIPS = ROOM_CLIPS.map(({ name, dur, once }) => ({ name, dur, once: !!once }));
export const ACTOR_BONE = B;

// ── Root motion. The clip plays in place and the instance moves at a constant speed, so for the
// stance foot to stay put the pelvis has to surge ahead when the legs are fast and drop back when
// they are slow. The surge is baked into the clip, and its average speed is the stride. Solved on
// first use rather than at import, because windshield.js imports this module at boot. ──────────────
function solveRoot(clip) {
  if (clip.surge) return;
  // a captured gait's feet go back at the walk's own speed by the way it's made (actor-gait-mocap.js): nothing to solve
  if (clip.strideAt) { clip.stride = clip.strideAt(0, 1); clip.surge = () => 0; return; }
  // a walk played n strides to a cycle (walkSmoke) takes its root off the walk it's made of
  if (clip.of) {
    const w = CLIPS.find((c) => c.name === clip.of);
    solveRoot(w);
    clip.stride = w.stride * clip.n;
    clip.surge = (p) => w.surge((p * clip.n) % 1);
    return;
  }
  // Points along each sole in the foot bone's own frame, heel to toe: the shoe's own sole line
  // (figure.js figureSole), which curves up at the heel and the toe. The one lowest on the ground is
  // what the foot is pivoting on, so it's the one that has to stay still: locking the ankle instead
  // lets the heel skate at strike and the toes skate at push-off. Past the ball of the foot a point
  // rides the toe bone, which stays flat while the heel comes up.
  const R = rootOf(clip.fn, 0, 256, !!clip.fly);
  clip.stride = R.stride; clip.surge = R.surge;
}
// The surge and the stride of a walk posed by `fn`, going `a` radians off ahead (positive toward the figure's
// left, actor-gait.js gaitDir), solved at S points: how far the planted foot's lowest point moves along that way.
// `fly`: the clip leaves the ground (a run), and its time in the air is coasted, below.
function rootOf(fn, a, S, fly = false) {
  const SOLE = figureSole().map(([z, y]) => [0, y - REST[B.footL][1], z]);
  const BALL = BONES[B.toeL][2];
  const ca = Math.cos(a), sa = Math.sin(a), pts = [];
  for (let i = 0; i <= S; i++) {
    const W = fk(fn((i / S) % 1));
    pts.push([[B.footL, B.toeL], [B.footR, B.toeR]].map(([f, t]) => {
      const m = W[f];
      return { ankle: m[13], sole: SOLE.map(([x, y, z]) => {
        const [M, px, py, pz] = z > BALL[2] ? [W[t], x - BALL[0], y - BALL[1], z - BALL[2]] : [m, x, y, z];
        return [M[1] * px + M[5] * py + M[9] * pz + M[13], ca * (M[2] * px + M[6] * py + M[10] * pz + M[14]) + sa * (M[0] * px + M[4] * py + M[8] * pz + M[12])];
      }) };
    }));
  }
  // A run has both feet off the ground between steps (actor-gait.js `fly`, only a clip that says so): nothing is planted then, so the body
  // coasts at the walk's average speed, and the steps it took on the ground are what that average is made of. A
  // sample is in the air when its lowest sole point is more than AIR metres over the lowest any sample gets to.
  const AIR = 0.012;
  let floor = Infinity;
  if (fly) for (const P of pts) for (const f of P) for (const q of f.sole) if (q[0] < floor) floor = q[0];
  const v = new Float64Array(S), up = new Uint8Array(S);
  let mean = 0, ground = 0, nUp = 0;
  for (let i = 0; i < S; i++) {
    // The lowest point of either sole is the foot that's down and its pivot. (The lower ankle used to
    // choose the foot, which in double support pinned the leading heel while the trailing toe was
    // still the lowest thing on the body and slid.)
    let foot = 0, k = 0;
    for (let f = 0; f < 2; f++) { const s = pts[i][f].sole; for (let j = 0; j < s.length; j++) if (s[j][0] < pts[i][foot].sole[k][0]) { foot = f; k = j; } }
    const sole = pts[i][foot].sole;
    if (fly && sole[k][0] > floor + AIR) { up[i] = 1; nUp++; continue; }
    v[i] = -(pts[i + 1][foot].sole[k][1] - sole[k][1]);
    ground += v[i];
  }
  mean = nUp < S ? ground / (S - nUp) : 0;
  for (let i = 0; i < S; i++) if (up[i]) v[i] = mean;
  const surge = new Float64Array(S + 1);
  for (let i = 0; i < S; i++) surge[i + 1] = surge[i] + v[i] - mean;
  const avg = surge.reduce((x, y) => x + y, 0) / (S + 1);
  return { stride: mean * S, surge: (p) => { const x = p * S, i = Math.floor(x), t = x - i; return surge[i] + (surge[Math.min(S, i + 1)] - surge[i]) * t - avg; } };
}
// A clip that leaves the floor (`lifts`: a run, actor-gait.js `spring`): how far its lowest sole is over the clip's own
// floor at phase `ph`, metres, off a table of AIR_N poses made the first time it's asked. A body is stood on its lowest
// sole (the bake's frames, gl/room-people.js), which put a runner's feet back on the ground in the air and dropped the
// whole body a few centimetres at every flight instead of lifting it; this is what to stand it that much higher.
const AIR_N = 64;
function clipAir(clip, ph) {
  if (!clip.airT) {
    const SOLE = figureSole().map(([z, y]) => [y - REST[B.footL][1], z]), BALL = BONES[B.toeL][2], T = new Float64Array(AIR_N + 1);
    for (let i = 0; i < AIR_N + (clip.hang ? 1 : 0); i++) {
      const W = fk(clip.fn(i / AIR_N));
      let lo = Infinity;
      for (const [f, t] of [[B.footL, B.toeL], [B.footR, B.toeR]]) for (const [y, z] of SOLE) {
        const [M, py, pz] = z > BALL[2] ? [W[t], y - BALL[1], z - BALL[2]] : [W[f], y, z];
        lo = Math.min(lo, M[5] * py + M[9] * pz + M[13]);
      }
      T[i] = lo;
    }
    // (`hang`: posed in a frame of its own, a diver or somebody half on to a bike, so the clip's zero is the floor)
    const floor = clip.hang ? 0 : Math.min(...T.subarray(0, AIR_N));
    for (let i = 0; i < AIR_N; i++) T[i] -= floor;
    if (!clip.hang) T[AIR_N] = T[0];   // (one that plays once ends where it ends)
    clip.airT = T;
  }
  const x = (((ph % 1) + 1) % 1) * AIR_N, i = Math.floor(x), u = x - i;
  return clip.airT[i] + (clip.airT[Math.min(AIR_N, i + 1)] - clip.airT[i]) * u;
}
// A gait walked another way than ahead (clip.dirFn, actor-gait.js): its root solved in eight headings, each the first
// time it's asked for (a few milliseconds), and a heading between two mixed from them.
const DIR_BINS = 8, DIR_STEP = (2 * Math.PI) / DIR_BINS;
// (and for a stride scaled by `sk`, STRIDE_K: solved at scales STRIDE_STEP apart and mixed between, as the ways are)
function dirRoot(clip, a, sk = 1) {
  solveRoot(clip);
  if (clip.strideAt) return { stride: clip.strideAt(a, sk), surge: clip.surge };
  const x = ((a / DIR_STEP) % DIR_BINS + DIR_BINS) % DIR_BINS, i = Math.floor(x) % DIR_BINS, j = (i + 1) % DIR_BINS, t = x - Math.floor(x);
  const sx = (sk - STRIDE_K[0]) / STRIDE_STEP, si = Math.max(0, Math.min(STRIDE_BINS - 1, Math.floor(sx))), sj = Math.min(STRIDE_BINS - 1, si + 1), u = Math.max(0, Math.min(1, sx - si));
  const bins = clip.dirs || (clip.dirs = []);
  const s1 = (q) => Math.abs(STRIDE_K[0] + q * STRIDE_STEP - 1) < 1e-6;
  const bin = (k, q) => {
    const key = k * STRIDE_BINS + q;
    if (bins[key]) return bins[key];
    const kq = STRIDE_K[0] + q * STRIDE_STEP;
    return (bins[key] = k === 0 && s1(q) ? { stride: clip.stride, surge: clip.surge } : rootOf((p) => clip.dirFn(p, k * DIR_STEP, s1(q) ? 1 : kq), k * DIR_STEP, 128, !!clip.fly));
  };
  const at = (k) => { const A = bin(k, si), Bq = u > 1e-4 ? bin(k, sj) : A; return { stride: A.stride + (Bq.stride - A.stride) * u, surge: (p) => A.surge(p) + (Bq.surge(p) - A.surge(p)) * u }; };
  const A = at(i), Bb = t > 1e-4 ? at(j) : A;
  return { stride: A.stride + (Bb.stride - A.stride) * t, surge: (p) => A.surge(p) + (Bb.surge(p) - A.surge(p)) * t };
}
// The stride scales a gait is solved at: 0.7 to 1 in steps of 0.05. Shorter only: longer, the legs over-reach. strideK clamps one to the range,
// and gives 1 for anything within a whisker of it (or no number), so an ordinary walk is the clip as authored.
export const STRIDE_K = [0.7, 1];
const STRIDE_STEP = 0.05, STRIDE_BINS = Math.round((STRIDE_K[1] - STRIDE_K[0]) / STRIDE_STEP) + 1;
const strideK = (s, clip) => { const K = clip?.strideK || STRIDE_K; return Number.isFinite(s) && Math.abs(s - 1) > 0.005 ? Math.max(K[0], Math.min(K[1], s)) : 1; };
// The step's scale for somebody walking at `v` metres a second. In a walk the step and how often it comes grow about alike
// with speed, so the step takes the square root (Grieve and Gear, 1966); a run gets faster nearly all by its step, up to
// about 7 m/s (`strideBy` 1). 1 for a gait with one stride.
export function actorStrideFor(name, v) {
  const c = ROOM_CLIPS.find((x) => x.name === name), v0 = actorWalkSpeed(name), K = c?.strideK || STRIDE_K;
  return v0 > 0 ? Math.max(K[0], Math.min(K[1], Math.pow(Math.max(0, v) / v0, c?.strideBy ?? 0.5))) : 1;
}
const offAhead = (dir) => Number.isFinite(dir) && Math.abs(Math.atan2(Math.sin(dir), Math.cos(dir))) > 0.01;
// Metres covered by one walk cycle (two steps). A walker's phase is distance / stride.
// `name` is any walk clip: the street's `walk` or one of ROOM's gaits.
// `dir` is the way they're going against the way they face (actor-gait.js gaitDir); a walk with no way of its own
// (the street's baked `walk`) takes the gaits' share of a step for it, as near as matters for its phase.
// `sk` is a stride scale (actor-gait.js), for a ROOM gait; the street's `walk` has one stride.
export function actorStrideM(name = 'walk', dir = 0, sk = 1) {
  const c = CLIPS.find((x) => x.name === name && x.walk) || ROOM_CLIPS.find((x) => x.name === name && x.walk) || CLIPS[0];
  solveRoot(c);
  const k = c.dirFn && !c.fixedStride ? strideK(sk, c) : 1;
  if (!offAhead(dir) && k === 1) return c.stride;
  return c.dirFn ? dirRoot(c, offAhead(dir) ? dir : 0, k).stride : c.stride * gaitDir(dir).k;
}
// Where in a walk clip's cycle each foot comes down, { L, R } in cycles, going `dir` at the stride scale `sk`: a captured
// gait's own (actor-mocap.js), and a hand-written one's by its rule, the right foot at 0 and the left half way round. Your
// footsteps are sounded on these (foot-gait.js).
export function actorStrikes(name = 'walk', dir = 0, sk = 1) {
  const c = ROOM_CLIPS.find((x) => x.name === name && x.walk);
  return c?.strikes ? c.strikes(offAhead(dir) ? dir : 0, strideK(sk, c)) : { L: 0.5, R: 0 };
}
// The speed a walk clip goes at as authored, metres a second: its stride over its cycle. A walker going slower takes
// shorter steps, faster longer (gl/room-people.js, STRIDE_K).
export function actorWalkSpeed(name) {
  const c = ROOM_CLIPS.find((x) => x.name === name && x.walk) || CLIPS.find((x) => x.name === name && x.walk);
  if (!c || c.fixedStride) return 0;
  solveRoot(c);
  return c.stride / (c.dur || 1);
}

// ── Half floats: the pose textures cost 8 bytes a texel instead of 16. ─────────────────────────────
const _f = new Float32Array(1), _u = new Uint32Array(_f.buffer);
function toHalf(v) {
  _f[0] = v; const x = _u[0];
  const sign = (x >>> 16) & 0x8000;
  let e = ((x >>> 23) & 0xff) - 127 + 15, m = x & 0x7fffff;
  if (e <= 0) { if (e < -10) return sign; m = (m | 0x800000) >> (1 - e); return sign | ((m + 0x1000) >> 13); }
  if (e >= 31) return sign | 0x7c00;
  let h = sign | (e << 10) | (m >> 13);
  if (m & 0x1000) h++;
  return h;
}

// ── The bake ───────────────────────────────────────────────────────────────────────────────────────
// Every vertex skinned for every frame of every clip, written as texels: a column per vertex (wrapped
// so no row is wider than 1024, well inside WebGL2's guaranteed 2048), a band of `rows` rows per frame.
// Positions and normals are separate RGBA16F textures of the same shape. Built once and kept:
//
//   { nv, nt, W, rows, H, frames, pos, nrm, mat, idx, top, clips: { walk|idle|wave: { row0, len, dur } },
//     preview, bones, far }  where `preview` is the unhalved positions, frame-major, for the gate and
//     the Modelshop, `bones` is the head and neck matrices (see ACTOR_HEAD_BONES), and `far` is the
//     same shape again for the lod-1 body (see buildBody) at half the frames, without `bones`.
//
// The whole bake is about 2 ms a frame, 112 frames, so the game takes it in slices (actorBakeStep)
// and draws the billboard until it is done, rather than stalling one frame for a quarter of a second.
//
// The head (actor-head.js) isn't baked: it's rigid on the head bone, and its neck blends the head
// bone into the neck bone, so a frame of it is two matrices rather than a column per vertex. The
// near bake writes them into `bones`, a frame a row of ACTOR_HEAD_BONES.texels RGBA32F texels: the
// head's matrix then the neck's, each as its three rows [m00 m01 m02 tx], [m10 …], [m20 …]. Each
// takes a bind-space point to where the bake puts it, root surge and drop to the ground included,
// so a head drawn with them sits on the body exactly. Rows line up with the pose texture's frames
// (a clip's row0 is its first row here too).
//
// The game's near body has no head of its own (buildBody `head` false), so its `top` is measured off
// the old head riding the head bone, which is the number the old head gave. windshield.js sizes
// everybody from it, so nobody changes height when their head does.
//
// With ACTOR_BAKE.hd on there's a near and a far bake for each of ACTOR_SILHOUETTES, in `sils`, and the
// bake itself is the first of them, so a reader that knows nothing of silhouettes gets the coat. Every
// silhouette's near body stands on the first one's ground (`ground`, a frame's drop), so the one set of
// head bones fits them all. The whole of it is several seconds of work, so in a browser it goes to a
// worker (actor-bake-worker.js) and the street draws the billboard until it's back.
// The right hand rides along at 6, for the cigarette (gl/actor-smoke.js).
export const ACTOR_HEAD_BONES = { texels: 9, head: 0, neck: 3, handR: 6 };
let _bake = null, _job = null, _done = [], _bakeHead = null, _worker = null;
// The far body's clips have half the frames: at a few pixels nobody can count them.
const clipFrames = (clip, lod) => (lod ? clip.frames >> 1 : clip.frames);
const silCount = () => (ACTOR_BAKE.hd ? ACTOR_SILHOUETTES.length : 1);
function bakeBegin(lod = 0, head = true, sil = 0, ground = null) {
  for (const c of CLIPS) if (c.walk) solveRoot(c);
  const M = buildBody(lod, head, sil);
  const nv = M.p.length / 3, rows = Math.ceil(nv / 2048), W = Math.ceil(nv / rows);   // one row a frame while it fits WebGL2's 2048, so the clips get the height
  const frames = CLIPS.reduce((x, c) => x + clipFrames(c, lod), 0), H = frames * rows;
  // The old head's points on the head bone alone, to measure `top` with when the head isn't baked.
  let crown = null;
  if (!head) {
    const F = buildBody(lod, true, sil), c = [];
    for (let v = 0; v < F.w.length; v++) if (F.b0[v] === B.head && F.b1[v] === B.head) c.push(F.p[v * 3], F.p[v * 3 + 1], F.p[v * 3 + 2]);
    crown = new Float64Array(c);
  }
  const lean = !!(ACTOR_BAKE.skin && ACTOR_BAKE.hd), lead = !lod && !sil;
  return {
    lean, lead,
    lod, sil, nv, nt: M.i.length / 3, W, rows, H, frames, top: 0, ci: 0, f: 0, F: 0, clips: {}, crown,
    ground: ground || new Float32Array(frames), ownGround: !ground,
    pos: lean ? null : new Uint16Array(W * H * 4), nrm: lean ? null : new Uint16Array(W * H * 4), preview: lean ? null : new Float32Array(nv * frames * 3),
    bones: lod || (lean && !lead) ? null : new Float32Array(frames * ACTOR_HEAD_BONES.texels * 4),
    skel: lod || (lean && !lead) ? null : new Float32Array(frames * BONES.length * 12),
    P: new Float32Array(nv * 3), Nn: new Float32Array(nv * 3), mat: new Float32Array(M.m), body: Float32Array.from({ length: nv * 4 }, (_, i) => M.body[i] || 0),
    rp: new Float64Array(M.p), rw: new Float64Array(M.w), b0: new Uint8Array(M.b0), b1: new Uint8Array(M.b1), ix: new Uint16Array(M.i),
  };
}
function bakeFrame(J) {
  const clip = CLIPS[J.ci], len = clipFrames(clip, J.lod);
  if (J.f === 0) J.clips[clip.name] = { row0: J.F, len, dur: clip.dur };
  // a skinned body past the first is posed for the idle alone, which its `top` is measured off
  if (J.lean && !J.lead && clip.name !== 'idle') { J.F += len; J.f = 0; J.ci++; return J.ci >= CLIPS.length; }
  const { nv, W, rows, P, Nn, rp, rw, b0, b1, ix, pos, nrm } = J;
  const ph = J.f / len, pose = clip.fn(ph);
  if (clip.surge) pose.root[2] += clip.surge(ph);
  const S = skinMats(fk(pose));
  let minY = Infinity;
  for (let v = 0; v < nv; v++) {
    const x = rp[v * 3], y = rp[v * 3 + 1], z = rp[v * 3 + 2], w = rw[v], u = 1 - w;
    const a = S[b0[v]], b = S[b1[v]];
    const px = w * (a[0] * x + a[4] * y + a[8] * z + a[12]) + u * (b[0] * x + b[4] * y + b[8] * z + b[12]);
    const py = w * (a[1] * x + a[5] * y + a[9] * z + a[13]) + u * (b[1] * x + b[5] * y + b[9] * z + b[13]);
    const pz = w * (a[2] * x + a[6] * y + a[10] * z + a[14]) + u * (b[2] * x + b[6] * y + b[10] * z + b[14]);
    P[v * 3] = px; P[v * 3 + 1] = py; P[v * 3 + 2] = pz;
    if (py < minY) minY = py;
  }
  // Height: whichever foot is lowest touches the ground. The walk's bob comes out of this. A
  // silhouette after the first stands on the first one's ground, so the heads fit it too.
  // (a run's in the air between steps: it stands that much over it, clipAir)
  if (clip.lifts) minY -= clipAir(clip, ph);
  if (clip.airs) minY *= 1 - clip.airs(ph);
  if (J.ownGround) J.ground[J.F] = minY; else minY = J.ground[J.F];
  const idle = clip.name === 'idle';
  for (let v = 0; v < nv; v++) { const y = (P[v * 3 + 1] -= minY); if (idle && y > J.top) J.top = y; }
  if (idle && J.crown) {
    const h = S[B.head], C = J.crown;
    for (let i = 0; i < C.length; i += 3) { const y = h[1] * C[i] + h[5] * C[i + 1] + h[9] * C[i + 2] + h[13] - minY; if (y > J.top) J.top = y; }
  }
  if (!J.lean) Nn.fill(0);
  if (!J.lean) for (let t = 0; t < ix.length; t += 3) {
    const i0 = ix[t] * 3, i1 = ix[t + 1] * 3, i2 = ix[t + 2] * 3;
    const ux = P[i1] - P[i0], uy = P[i1 + 1] - P[i0 + 1], uz = P[i1 + 2] - P[i0 + 2];
    const vx = P[i2] - P[i0], vy = P[i2 + 1] - P[i0 + 1], vz = P[i2 + 2] - P[i0 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    Nn[i0] += nx; Nn[i0 + 1] += ny; Nn[i0 + 2] += nz;
    Nn[i1] += nx; Nn[i1 + 1] += ny; Nn[i1 + 2] += nz;
    Nn[i2] += nx; Nn[i2 + 1] += ny; Nn[i2 + 2] += nz;
  }
  const F = J.F;
  if (!J.lean) for (let v = 0; v < nv; v++) {
    const o = ((F * rows + Math.floor(v / W)) * W + (v % W)) * 4;
    const nx = Nn[v * 3], ny = Nn[v * 3 + 1], nz = Nn[v * 3 + 2], l = Math.hypot(nx, ny, nz) || 1;
    pos[o] = toHalf(P[v * 3]); pos[o + 1] = toHalf(P[v * 3 + 1]); pos[o + 2] = toHalf(P[v * 3 + 2]); pos[o + 3] = 0x3c00;
    nrm[o] = toHalf(nx / l); nrm[o + 1] = toHalf(ny / l); nrm[o + 2] = toHalf(nz / l); nrm[o + 3] = 0;
  }
  if (!J.lean) J.preview.set(P, F * nv * 3);
  if (J.bones) {
    for (const [bone, at] of [[B.head, ACTOR_HEAD_BONES.head], [B.neck, ACTOR_HEAD_BONES.neck], [B.handR, ACTOR_HEAD_BONES.handR]]) {
      const m = S[bone], o = (F * ACTOR_HEAD_BONES.texels + at) * 4;
      for (let r = 0; r < 3; r++) {
        J.bones[o + r * 4] = m[r]; J.bones[o + r * 4 + 1] = m[4 + r]; J.bones[o + r * 4 + 2] = m[8 + r];
        J.bones[o + r * 4 + 3] = m[12 + r] - (r === 1 ? minY : 0);
      }
    }
  }
  if (J.skel) {
    // every bone, as the head's three are: an outfit body (actorOutfitBody) skins from these on the GPU
    for (let bone = 0; bone < BONES.length; bone++) {
      const m = S[bone], o = (F * BONES.length + bone) * 12;
      for (let r = 0; r < 3; r++) {
        J.skel[o + r * 4] = m[r]; J.skel[o + r * 4 + 1] = m[4 + r]; J.skel[o + r * 4 + 2] = m[8 + r];
        J.skel[o + r * 4 + 3] = m[12 + r] - (r === 1 ? minY : 0);
      }
    }
  }
  J.F++;
  if (++J.f >= len) { J.f = 0; J.ci++; }
  return J.ci >= CLIPS.length;
}
// A skinned body's bind mesh, laid out as actorOutfitBody's: positions, normals (area-weighted, as a frame's are), the
// material with two bones and a weight, the bodies' four numbers.
function bindOut(J) {
  const { nv, rp, rw, b0, b1, ix } = J, p = Float32Array.from(rp), n = new Float32Array(nv * 3), mb = new Float32Array(nv * 4);
  for (let t = 0; t < ix.length; t += 3) {
    const a = ix[t] * 3, b = ix[t + 1] * 3, c = ix[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const o of [a, b, c]) { n[o] += x; n[o + 1] += y; n[o + 2] += z; }
  }
  for (let v = 0; v < nv; v++) {
    const o = v * 3, l = Math.hypot(n[o], n[o + 1], n[o + 2]) || 1;
    n[o] /= l; n[o + 1] /= l; n[o + 2] /= l;
    mb[v * 4] = J.mat[v]; mb[v * 4 + 1] = b0[v]; mb[v * 4 + 2] = b1[v]; mb[v * 4 + 3] = rw[v];
  }
  return { nv, nt: J.nt, W: J.W, rows: J.rows, H: J.H, frames: J.frames, skinned: true, p, n, mb, body: J.body, i: ix,
    top: J.top, clips: J.clips, bones: J.bones, skel: J.skel, sil: J.sil, ground: J.ground };
}
const bakeOut = (J) => (J.lean ? bindOut(J) : { nv: J.nv, nt: J.nt, W: J.W, rows: J.rows, H: J.H, frames: J.frames, pos: J.pos, nrm: J.nrm,
  mat: J.mat, body: J.body, idx: J.ix, top: J.top, clips: J.clips, preview: J.preview, bones: J.bones, skel: J.skel, sil: J.sil, ground: J.ground });
// The next job: each silhouette's near body (without its head) and then its far one. `_done` holds
// the finished ones in that order.
function nextJob() {
  const k = _done.length, s = k >> 1, far = k & 1;
  if (s >= silCount()) return null;
  return far ? bakeBegin(1, true, s) : bakeBegin(0, false, s, s ? _done[0].ground : null);
}
function bakeFinish() {
  const sils = [];
  for (let s = 0; s < _done.length; s += 2) sils.push({ ..._done[s], far: _done[s + 1] });
  return { ...sils[0], sils };
}
// The HD bake in a worker, when there's a browser to have one: true while it runs or once it's back,
// false if this can't (no Worker, or it failed), and the bake goes on in slices here instead.
function bakeInWorker() {
  if (_worker !== null) return _worker !== false;
  try {
    if (typeof Worker !== 'function' || typeof document === 'undefined') { _worker = false; return false; }
    const w = new Worker(new URL('./actor-bake-worker.js', import.meta.url), { type: 'module' });
    _worker = w;
    w.onmessage = (e) => { if (e.data && e.data.bake && _worker === w) _bake = e.data.bake; w.terminate(); };
    w.onerror = () => { w.terminate(); if (_worker === w) _worker = false; };
    w.postMessage({ hd: ACTOR_BAKE.hd, light: ACTOR_BAKE.light, skin: true });
    return true;
  } catch { _worker = false; return false; }
}
// Bake for up to `budgetMs`, then return: the finished bake once there is one, null until then.
// The near body (without its head) bakes first and the far one after it, a silhouette at a time; the
// bake is ready once all of them are.
export function actorBakeStep(budgetMs = 2) {
  if (_bake) return _bake;
  if (ACTOR_BAKE.hd && budgetMs !== Infinity && bakeInWorker()) return _bake;
  if (!_job) _job = nextJob();
  const t0 = performance.now();
  for (;;) {
    if (bakeFrame(_job)) {
      _done.push(bakeOut(_job));
      _job = nextJob();
      if (!_job) { _bake = bakeFinish(); return _bake; }
    }
    if (performance.now() - t0 >= budgetMs) return null;
  }
}
// The finished bake if there is one, without doing any work.
export const actorBakeReady = () => _bake;
// Throw the bake away, so the next step starts again: after flipping ACTOR_BAKE.hd in the lab or the
// console. gl/actors.js sees the new bake and uploads it.
export function actorBakeReset() {
  if (_worker && _worker !== false) _worker.terminate();
  _bake = null; _job = null; _done = []; _bakeHead = null; _worker = null;
}
// The whole bake at once, for the gate and the Modelshop. `head: true` is the near body with its old
// head on, which the Actor Lab finds its parts in and the gate measures the bones against; its far
// body is the game's.
// It doesn't wait for every silhouette: a room asks for this, and only needs the coat.
export function actorBake({ head = false } = {}) {
  if (!head) return actorBakeStep(Infinity);
  if (!_bakeHead) {
    const run = (J) => { while (!bakeFrame(J)); return bakeOut(J); };
    const near = run(bakeBegin(0, true));
    _bakeHead = { ...near, far: _bake ? _bake.far : run(bakeBegin(1, true)), sils: _bake ? _bake.sils : null };
  }
  return _bakeHead;
}
// A clip's pose at `phase` as skin matrices, one a bone (column-major 4×4, bind space to the clip's
// own, the walk's root surge in but not the drop to the ground): for a figure posed on the CPU and
// skinned on the GPU (gl/room-people.js figurePeople). `name` is an ACTOR_CLIPS, ACTOR_ROOM_CLIPS or
// ACTOR_FAN_CLIPS name (the stands' close-up fans, gl/crowd-hd.js, play the fans' own clips).
const clipNamed = (name) => CLIPS.find((c) => c.name === name) || ROOM_CLIPS.find((c) => c.name === name) || FAN_CLIPS.find((c) => c.name === name) || CLIPS[1];
// a clip's phase: a loop's wrapped, a fan clip played by a value (fanRise) held between 0 and 1
const phaseIn = (clip, ph) => (clip.k ? Math.min(1, Math.max(0, ph)) : ((ph % 1) + 1) % 1);
//
// `opt` turns the body two ways that aren't the clip's own. `dir` (radians, positive toward the figure's left): a gait
// walked that way off where they face, backwards, sideways or on a diagonal (actor-gait.js gaitDir); a clip that isn't
// a gait ignores it. `twist` (radians, the same way round): the upper body turned off the legs, a share each on the
// small of the back, the chest and the neck, so somebody looks round or keeps their shoulders on something while their
// feet go another way. Any clip takes it.
const TWIST = [['spine', 0.3], ['chest', 0.4], ['neck', 0.3]];
// EACH ARM ON ITS OWN (`opt.arms`: { L, R }, each { clip, phase, k }): that arm's upper arm, forearm and hand taken from
// its own clip at its own phase, mixed in by k (0 the body's clip, 1 all the arm's own), so one hand can come up while
// the other hangs or does something else. Either side may be left out. Any clip but a walk may drive an arm.
const ARM_OWN = { L: ['uarmL', 'farmL', 'handL'], R: ['uarmR', 'farmR', 'handR'] };
function armsOver(pose, arms) {
  if (!arms) return;
  for (const side of ['L', 'R']) {
    const a = arms[side], k = a ? Math.max(0, Math.min(1, a.k ?? 1)) : 0;
    if (!a?.clip || k < 1e-3) continue;
    const c = clipNamed(a.clip), A = c.fn(phaseIn(c, a.phase || 0));
    for (const b of ARM_OWN[side]) { const i = B[b] * 3; for (let j = 0; j < 3; j++) pose.r[i + j] += (A.r[i + j] - pose.r[i + j]) * k; }
  }
}
// COMIC TIMING (`opt.toon`, motion-style.js): the cartoon animation filter's difference for a clip, the upper body's
// turns less their Gaussian-smoothed selves, sampled TOON_N times round the clip once and kept. A loop wraps round its
// ends and a one-way clip (`k`) holds them. A difference over half a radian is an angle wrapping, not a move, and
// is dropped.
const TOON_BONES = ['spine', 'chest', 'neck', 'head', 'uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR'];
const TOON_N = 64, _toon = new Map();
function toonTable(clip, sigmaS) {
  const key = clip.name + '|' + sigmaS;
  let T = _toon.get(key);
  if (T) return T;
  const at = TOON_BONES.flatMap((b) => (Number.isFinite(B[b]) ? [B[b] * 3, B[b] * 3 + 1, B[b] * 3 + 2] : []));
  const nc = at.length, raw = new Float64Array(TOON_N * nc), res = new Float64Array(TOON_N * nc);
  for (let i = 0; i < TOON_N; i++) {
    const P = clip.fn(clip.k ? i / (TOON_N - 1) : i / TOON_N);
    for (let j = 0; j < nc; j++) raw[i * nc + j] = P.r[at[j]];
  }
  const sig = Math.max(0.3, (sigmaS / Math.max(0.2, clip.dur || 2)) * TOON_N), rad = Math.min(16, Math.ceil(sig * 3));
  const w = []; let ws = 0;
  for (let d = -rad; d <= rad; d++) { const v = Math.exp(-(d * d) / (2 * sig * sig)); w.push(v); ws += v; }
  for (let i = 0; i < TOON_N; i++) {
    for (let j = 0; j < nc; j++) {
      let s = 0;
      for (let d = -rad; d <= rad; d++) {
        let n = i + d;
        n = clip.k ? Math.max(0, Math.min(TOON_N - 1, n)) : ((n % TOON_N) + TOON_N) % TOON_N;
        s += raw[n * nc + j] * w[d + rad];
      }
      const r = raw[i * nc + j] - s / ws;
      res[i * nc + j] = Math.abs(r) > 0.5 ? 0 : r;
    }
  }
  T = { at, nc, res };
  _toon.set(key, T);
  return T;
}
// `toon` ({ k, sigma }) laid on `pose` at `ph`: the clip's own difference there, `k` times.
function toonOver(pose, clip, ph, toon0) {
  // (an edited clip says how much of it it takes: one with a wind-up keyed by hand would get a second on top)
  if (clip.club) return;   // (its beats are drawn as hard as that dancer hits them already)
  const share = clip.edit?.toon ?? 1, toon = toon0 && share !== 1 ? { ...toon0, k: toon0.k * share } : toon0;
  if (!toon || !(toon.k > 0)) return;
  if (clip.walk) solveRoot(clip);
  const T = toonTable(clip, toon.sigma || 0.09), f = clip.k ? ph * (TOON_N - 1) : ph * TOON_N;
  const i0 = Math.floor(f), u = f - i0;
  const a = clip.k ? Math.min(TOON_N - 1, i0) : i0 % TOON_N, b = clip.k ? Math.min(TOON_N - 1, i0 + 1) : (i0 + 1) % TOON_N;
  for (let j = 0; j < T.nc; j++) pose.r[T.at[j]] += toon.k * (T.res[a * T.nc + j] + (T.res[b * T.nc + j] - T.res[a * T.nc + j]) * u);
}
export function actorSkinAt(name, phase, opt = null) {
  const clip = clipNamed(name);
  if (clip.walk) solveRoot(clip);
  const ph = phaseIn(clip, phase), dir = opt && clip.dirFn && offAhead(opt.dir) ? opt.dir : 0;
  // `stride`: the step scaled for their speed (actor-gait.js pose `sk`; a ROOM gait only)
  const sk = opt && clip.dirFn && !clip.fixedStride ? strideK(opt.stride, clip) : 1;
  // `style` ({ style, seed }): the person walking it (actor-gait-style.js; a captured gait only)
  const who = opt?.style && clip.mocap && clip.walk ? { ...opt.style, at: phase } : null;
  const pose = dir || sk !== 1 || who ? clip.dirFn(ph, dir, sk, who) : clip.club && opt?.dancer ? clip.fn(ph, { ...opt.dancer, at: phase }) : clip.fn(ph);
  toonOver(pose, clip, ph, opt?.toon);
  if (dir || sk !== 1) { const sg = dirRoot(clip, dir, sk).surge(ph); pose.root[0] += sg * Math.sin(dir); pose.root[2] += sg * Math.cos(dir); }
  else if (clip.surge) pose.root[2] += clip.surge(ph);
  const tw = opt && Number.isFinite(opt.twist) ? Math.max(-1.6, Math.min(1.6, opt.twist)) : 0;
  if (Math.abs(tw) > 1e-4) for (const [b, k] of TWIST) setR(pose, b, 0, tw * k, 0);
  atPole(pose, opt, touchOf(clip, ph));
  armsOver(pose, opt?.arms);
  opt?.post?.(pose);   // (the last word on the pose before it's skinned: gl/room-people.js's inertialization)
  return skinMats(fk(pose));
}

// Several clips at once, each by its weight ([[name, phase, weight], …]), mixed on the pose as actorSkinMix
// mixes two: what a fan in the stands is doing, sat, getting up and cheering at once as gl/crowd.js FAN_GLSL
// mixes his baked frames. None may be the walk.
export function actorSkinBlend(list, opt = null) {
  const P = newPose();
  let sum = 0;
  for (const [name, ph, w] of list) {
    if (!(w > 0.001)) continue;
    const clip = clipNamed(name), A = clip.fn(phaseIn(clip, ph));
    for (let i = 0; i < P.r.length; i++) P.r[i] += A.r[i] * w;
    for (let i = 0; i < 3; i++) P.root[i] += A.root[i] * w;
    sum += w;
  }
  if (!(sum > 0)) return actorSkinAt('idle', 0);
  for (let i = 0; i < P.r.length; i++) P.r[i] /= sum;
  for (let i = 0; i < 3; i++) P.root[i] /= sum;
  opt?.post?.(P);
  return skinMats(fk(P));
}

// Two clips part-way from one to the other, mixed on the pose, not the matrices, so an arm swings round
// rather than cutting through the body. Neither may be the walk.
// For the checks (scripts/shapes/pole-fit.mjs): a clip at a phase, fitted to the pole as actorSkinAt fits it (`opt`, or
// not at all without), then measured against `cloud` (actor-pole.js cloudOf): each part's signed distance off the
// pole, and which hands are holding it.
export function actorPoleMeasure(name, phase, opt, cloud, at = POLE) {
  const clip = clipNamed(name);
  if (clip.walk) solveRoot(clip);
  const ph = phaseIn(clip, phase), pose = clip.fn(ph);
  atPole(pose, opt, touchOf(clip, ph));
  return { parts: poleSolve().measure(pose, cloud, at), hold: poleSolve().holding(pose, at), touch: touchOf(clip, ph) };
}
// `opt.pole` as actorSkinAt's: the mixed pose fitted to the pole, with what both clips mean to have on it.
// The hips' turn mixed as a turn, not angle by angle. The angles of a body turned right round (a dancer going round her
// pole, upside down on it) jump from one side of a half turn to the other between two poses next to each other, and
// mixed one by one they came out as a body turned some other way entirely: an invert mixed on the beat stood her
// back up. So the hips are mixed by the shortest way between their two turns (a quaternion slerp).
function quatOfR(R) {
  const tr = R[0] + R[4] + R[8];
  let w, x, y, z;
  if (tr > 0) { const s = 2 * Math.sqrt(tr + 1); w = s / 4; x = (R[7] - R[5]) / s; y = (R[2] - R[6]) / s; z = (R[3] - R[1]) / s; }
  else if (R[0] > R[4] && R[0] > R[8]) { const s = 2 * Math.sqrt(1 + R[0] - R[4] - R[8]); w = (R[7] - R[5]) / s; x = s / 4; y = (R[1] + R[3]) / s; z = (R[2] + R[6]) / s; }
  else if (R[4] > R[8]) { const s = 2 * Math.sqrt(1 + R[4] - R[0] - R[8]); w = (R[2] - R[6]) / s; x = (R[1] + R[3]) / s; y = s / 4; z = (R[5] + R[7]) / s; }
  else { const s = 2 * Math.sqrt(1 + R[8] - R[0] - R[4]); w = (R[3] - R[1]) / s; x = (R[2] + R[6]) / s; y = (R[5] + R[7]) / s; z = s / 4; }
  return [w, x, y, z];
}
function mixHips(P, A, Bp, k) {
  const i = B.pelvis * 3;
  if (Math.abs(A.r[i] - Bp.r[i]) + Math.abs(A.r[i + 1] - Bp.r[i + 1]) + Math.abs(A.r[i + 2] - Bp.r[i + 2]) < 1) return;
  const Rof = (Q) => m3(r3z(Q.r[i + 2]), m3(r3x(Q.r[i]), r3y(Q.r[i + 1])));
  const qa = quatOfR(Rof(A)), qb = quatOfR(Rof(Bp));
  let d = qa[0] * qb[0] + qa[1] * qb[1] + qa[2] * qb[2] + qa[3] * qb[3];
  if (d < 0) { for (let j = 0; j < 4; j++) qb[j] = -qb[j]; d = -d; }
  const th = Math.acos(Math.min(1, d)), sn = Math.sin(th);
  const wa = sn > 1e-6 ? Math.sin((1 - k) * th) / sn : 1 - k, wb = sn > 1e-6 ? Math.sin(k * th) / sn : k;
  const [w, x, y, z] = qa.map((v, j) => v * wa + qb[j] * wb);
  const R = [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
  P.r[i] = Math.asin(clamp(R[7], -1, 1)); P.r[i + 1] = Math.atan2(-R[6], R[8]); P.r[i + 2] = Math.atan2(-R[1], R[4]);
}
export function actorSkinMix(a, pa, b, pb, k, opt = null) {
  const pose = (name, ph) => { const clip = clipNamed(name), p = phaseIn(clip, ph), P = clip.club && opt?.dancer ? clip.fn(p, { ...opt.dancer, at: ph }) : clip.fn(p); toonOver(P, clip, p, opt?.toon); return P; };
  const A = pose(a, pa), Bp = pose(b, pb), P = newPose();
  for (let i = 0; i < P.r.length; i++) P.r[i] = A.r[i] + (Bp.r[i] - A.r[i]) * k;
  P.root = A.root.map((v, i) => v + (Bp.root[i] - v) * k);
  P.steps = mixSteps(A.steps, Bp.steps, k);
  mixHips(P, A, Bp, k);
  if (opt && opt.pole) { const ca = clipNamed(a), cb = clipNamed(b); atPole(P, opt, touchMix(touchOf(ca, phaseIn(ca, pa)), touchOf(cb, phaseIn(cb, pb)), k)); }
  armsOver(P, opt?.arms);
  opt?.post?.(P);
  return skinMats(fk(P));
}
// What a clip does to the face at `phase`: { open, round, shut }, or null if nothing.
export function actorClipFace(name, phase) {
  const c = ROOM_CLIPS.find((x) => x.name === name);
  if (!c) return null;
  const ph = ((phase % 1) + 1) % 1, f = c.face ? c.face(ph) : null;
  // a clip that leaves the floor says how high (gl/room-people.js stands it that much over its lowest sole)
  return c.lifts ? { ...(f || {}), air: Math.max(f?.air || 0, clipAir(c, ph)) } : f;
}

// The body unposed, in bind space, with each vertex's two bones and the first one's weight: for the
// gate, which measures the head's matrices against it. Built fresh; the game never calls it.
export function actorBind(lod = 0, head = true) {
  const M = buildBody(lod, head);
  return { p: new Float32Array(M.p), b0: new Uint8Array(M.b0), b1: new Uint8Array(M.b1), w: new Float32Array(M.w), mat: new Uint8Array(M.m), idx: new Uint16Array(M.i) };
}
// The body without its head, cut down to `tris` triangles from the sculpted figure in silhouette `sil`
// (ACTOR_SILHOUETTES), for the stands' fans (gl/fan-vat.js), who bake their own clips and wear their
// own head. As actorBind, plus `body`: how far each point moves along its normal for the three builds
// and a woman's, four a vertex, in metres. Kept by its arguments.
export function actorFanBody({ tris = 430, sil = 0 } = {}) {
  const M = buildBody(1, false, sil, tris);
  return { p: new Float32Array(M.p), b0: new Uint8Array(M.b0), b1: new Uint8Array(M.b1), w: new Float32Array(M.w), mat: new Uint8Array(M.m), idx: new Uint16Array(M.i), body: new Float32Array(M.body) };
}

// ── Outfit bodies: a crowd body for each outfit's shape ───────────────────────────────────────────
// The four silhouettes above are baked a vertex a frame, about 8 MB each, so a skirt, shorts or a hat
// can't have one, and somebody walking up changed shape as the close-up figure took over. An outfit body
// is the close-up figure in that person's cut, bottoms and hat, cut down to the crowd's budget as
// hdBody cuts the silhouettes, and posed on the GPU from the bake's bone matrices (bk.skel), so it plays
// every clip at no cost but its own vertices. Colours stay per person, on the instance.
//
// `shape` is { cut, bottoms, hat } (streetLook hands it over as `shape`). Returned in bind space:
// p and n (the figure's own normals), mb (the crowd's material slot, first bone, second bone, the first
// one's weight), body (as hdBody's) and i. The head stays actor-head.js's, as the silhouettes'.
export const OUTFIT_BODY = { on: 1, tris: 3600, hats: 1, keep: 64 };
export const outfitKey = (sh) => (sh ? `${sh.cut || 'coat'}|${sh.bottoms || ''}|${OUTFIT_BODY.hats ? sh.hat || '' : ''}` : '');
export function actorOutfitBody(shape, tris = OUTFIT_BODY.tris) {
  const spec = { cut: shape.cut || 'coat', bottoms: shape.bottoms || '', hat: OUTFIT_BODY.hats ? shape.hat || '' : '' };
  const at = (weight = null, build = 'average') => buildFigure({ ...spec, level: 'hd', sculpt: true, weight, build });
  const F = at();
  const keep = [];
  for (let t = 0; t < F.I.length; t += 3) {
    const a = F.I[t], b = F.I[t + 1], c = F.I[t + 2];
    if (!HD_DROP.has(F.S[a]) && !HD_DROP.has(F.S[b]) && !HD_DROP.has(F.S[c])) keep.push(a, b, c);
  }
  const cls = Uint8Array.from(F.S, (s) => SLOT_MAT[s] ?? (s === FIG_SLOT.hat ? HAIR : COAT));
  const skin = (v) => { const o = []; for (let k = 0; k < 4; k++) if (F.W[v * 4 + k] > 0) o.push([F.B[v * 4 + k], F.W[v * 4 + k]]); return o; };
  const { ids, I } = simplifyMesh({ P: F.P, I: keep, cls, skin, target: tris });
  const E = at(0), Me = at(0.5), En = at(1), Wo = at(0.5, 'woman');
  const same = [E, Me, En, Wo].every((G) => G.nv === F.nv);
  const along = (G, v, H = F) => (G.P[v * 3] - H.P[v * 3]) * F.N[v * 3] + (G.P[v * 3 + 1] - H.P[v * 3 + 1]) * F.N[v * 3 + 1] + (G.P[v * 3 + 2] - H.P[v * 3 + 2]) * F.N[v * 3 + 2];
  const bake = (b) => (b === FIGURE_BONE.clavL || b === FIGURE_BONE.clavR ? FIGURE_BONE.chest : b);
  const nv = ids.length, out = { key: outfitKey(spec), nv, p: new Float32Array(nv * 3), n: new Float32Array(nv * 3), mb: new Float32Array(nv * 4), body: new Float32Array(nv * 4), i: new Uint16Array(I) };
  ids.forEach((v, k) => {
    for (let j = 0; j < 3; j++) { out.p[k * 3 + j] = F.P[v * 3 + j]; out.n[k * 3 + j] = F.N[v * 3 + j]; }
    const w0 = F.W[v * 4], w1 = F.W[v * 4 + 1];
    out.mb[k * 4] = cls[v]; out.mb[k * 4 + 1] = bake(F.B[v * 4]); out.mb[k * 4 + 2] = bake(w1 > 0 ? F.B[v * 4 + 1] : F.B[v * 4]); out.mb[k * 4 + 3] = w0 / (w0 + w1 || 1);
    if (same) { out.body[k * 4] = along(E, v); out.body[k * 4 + 1] = along(Me, v); out.body[k * 4 + 2] = along(En, v); out.body[k * 4 + 3] = along(Wo, v, Me); }
  });
  return out;
}
// The outfit bodies built so far, by outfitKey, and the ones asked for. Each takes a second or so (five
// close-up figures and a simplify), so in a browser they're built in a worker one at a time, and whoever
// wears one waiting is drawn in their silhouette until it's back. Without a worker (Node, the gates) it's
// built where it's asked for.
const _outfits = new Map(), _outfitWant = [];
let _outfitWorker = null, _outfitBusy = '', _outfitRest = 0, _outfitRetryAt = 0, _outfitFails = 0;
function outfitNext() {
  if (_outfitBusy) return;
  // nothing to build for a while: the thread ends, and the next outfit nobody's worn makes another
  clearTimeout(_outfitRest);
  if (!_outfitWant.length) { _outfitRest = setTimeout(() => { if (!_outfitBusy && _outfitWorker) { _outfitWorker.terminate(); _outfitWorker = null; } }, 20000); return; }
  const sh = _outfitWant.shift(), k = outfitKey(sh);
  if (_outfits.has(k)) return outfitNext();
  _outfitBusy = k;
  _outfitWorker.postMessage({ shape: sh, tris: OUTFIT_BODY.tris, hats: OUTFIT_BODY.hats });
}
export function actorOutfitReady(shape) {
  if (!OUTFIT_BODY.on || !shape) return null;
  const k = outfitKey(shape), got = _outfits.get(k);
  if (got !== undefined) return got;
  // ⚠ A WORKER THAT FAILS IN A BROWSER NEVER HANDS THE BUILDS TO THE PAGE (2026-12-19). It fell back to building
  // every outfit body here, about a second each and up to `keep` of them, so one failed fetch (the dev server
  // restarting as the worker loaded) froze the first step out of the Clone Facility for 20 s. Now the people wait
  // in their silhouettes and the worker is tried again a little later; only Node (no document) builds in place.
  const browser = typeof document !== 'undefined';
  if (_outfitWorker === null && Date.now() >= _outfitRetryAt) {
    try {
      if (typeof Worker !== 'function' || !browser) throw 0;
      const w = new Worker(new URL('./actor-outfit-worker.js', import.meta.url), { type: 'module' });
      w.onmessage = (e) => { const b = e.data && e.data.body; _outfits.set(_outfitBusy, b || null); _outfitBusy = ''; outfitNext(); };
      w.onerror = () => {
        w.terminate();
        if (_outfitWorker === w) _outfitWorker = ++_outfitFails < 4 ? null : false;
        _outfitRetryAt = Date.now() + 10000 * _outfitFails;
        _outfitBusy = ''; _outfitWant.length = 0;   // asked for again by whoever still wears them
      };
      _outfitWorker = w;
    } catch { _outfitWorker = false; }
  }
  if (_outfits.size >= OUTFIT_BODY.keep) return null;
  if (_outfitWorker === false && !browser) { let b = null; try { b = actorOutfitBody(shape); } catch { /* the silhouette keeps them */ } _outfits.set(k, b); return b; }
  if (!_outfitWorker) return null;
  if (_outfitBusy !== k && !_outfitWant.some((s) => outfitKey(s) === k)) _outfitWant.push(shape);
  outfitNext();
  return null;
}
// What's built and waiting, for a bench and the gate.
export const actorOutfitStats = () => ({ built: _outfits.size, waiting: _outfitWant.length + (_outfitBusy ? 1 : 0) });

// ── Outfits ────────────────────────────────────────────────────────────────────────────────────────
// Colours as 0..255 sRGB, the unit every palette in windshield.js uses. Each entry is [rgb, weight];
// the weights keep the loud colours rare so a street reads as a street and not a parade.
//
// An outfit is picked from the actor's TOKEN, never from the NPC. The token is a salted hash that is
// stable for a session and means nothing across a restart (see street-actors.js); dressing a figure
// in the NPC's real clothes would turn "the man in the red coat" into an identity readable from a
// street away, which is the tracker the token exists to prevent.
export const ACTOR_OUTFITS = {
  coat: [
    [[52, 54, 58], 3], [[30, 29, 30], 2], [[36, 44, 70], 2], [[84, 92, 100], 2], [[78, 84, 50], 2],
    [[34, 70, 52], 1], [[120, 62, 34], 2], [[92, 30, 34], 1], [[150, 116, 76], 2], [[168, 132, 40], 1],
    [[34, 98, 104], 1], [[80, 44, 78], 1], [[78, 102, 132], 1], [[196, 188, 168], 1],
    [[214, 104, 30], 0.5], [[170, 40, 36], 0.5],
  ],
  legs: [
    [[34, 34, 38], 2], [[46, 62, 96], 2], [[88, 110, 150], 1.5], [[96, 98, 104], 1.5], [[150, 134, 98], 1.5],
    [[98, 70, 48], 1.5], [[84, 92, 56], 1], [[124, 50, 48], 0.7], [[180, 172, 150], 0.7], [[60, 44, 76], 0.5],
  ],
  skin: [
    [[236, 200, 172], 1], [[214, 170, 136], 1], [[190, 142, 106], 1], [[160, 112, 80], 1],
    [[124, 84, 58], 1], [[92, 62, 44], 1], [[66, 44, 32], 1],
  ],
  hair: [
    [[22, 18, 16], 4], [[52, 34, 22], 3], [[96, 64, 38], 2], [[120, 52, 28], 1], [[178, 146, 86], 1],
    [[150, 146, 140], 1], [[210, 208, 200], 0.5], [[40, 140, 140], 0.3], [[170, 40, 120], 0.3], [[220, 210, 170], 0.3],
  ],
  shoes: [
    [[26, 24, 24], 3], [[70, 46, 30], 2], [[90, 90, 92], 1], [[120, 92, 60], 1],
  ],
};
const PARTS = ['coat', 'legs', 'skin', 'hair', 'shoes'];
// What the coat, the trousers and the shoes are made of, by weight: the codes gl/actors.js lights.
// Plain cloth is the street; the rest are what catch the eye up close. Picked off the token like the
// colours, and for the same reason.
export const ACTOR_MATERIAL = { cloth: 0, satin: 1, leather: 2, vinyl: 3, metal: 4 };
export const ACTOR_MATERIALS = {
  coat: [[0, 70], [1, 8], [2, 12], [3, 7], [4, 3]],
  legs: [[0, 86], [1, 5], [2, 8], [4, 1]],
  shoes: [[0, 25], [2, 55], [3, 20]],
};
// Their slots in rand(k), clear of the colours' 0-4 and of 6-9, which windshield.js hashes for
// height, gait, heading and phase.
const MAT_K = { coat: 10, legs: 11, shoes: 12 };
function pick(list, r) {
  let total = 0;
  for (const [, w] of list) total += w;
  let x = r * total;
  for (const [c, w] of list) { if ((x -= w) < 0) return c; }
  return list[list.length - 1][0];
}
// `rand(k)` is a stable 0..1 per part index k (windshield.js passes the actor hash). Returns the five
// colours, `mat` ([coat, trousers, shoes] as ACTOR_MATERIAL codes), `face` (actorFace's pick, its
// layout's makeup and the lips' colour), and `tone`, the blob's six-way
// bucket, taken from the coat's lightness so a figure keeps roughly its brightness when it crosses
// between the mesh and the billboard.
// The street's body types, off until the sculpted figure goes live, so a street and its rooms change together.
export const ACTOR_BODIES = { on: false };
// [ectomorph, mesomorph, endomorph, woman]: how much of each offset a person's body takes (figure.js somaOf has the
// same scale). Off the token, like everything else on the street: the NPC's real build or sex would be a tracker
// readable from a street away. Slots 40 to 42; a face with makeup or long hair is usually a woman's.
function bodyOf(rand, face) {
  const w = (rand(40) + rand(41)) / 2, woman = rand(42) < (face.makeup || face.hairStyle === 3 ? 0.85 : 0.2) ? 1 : 0;
  return [Math.max(0, 1 - 2 * w), 1 - Math.abs(2 * w - 1), Math.max(0, 2 * w - 1), woman];
}
export function actorOutfit(rand) {
  const o = {};
  PARTS.forEach((p, k) => { o[p] = pick(ACTOR_OUTFITS[p], rand(k)); });
  o.mat = ['coat', 'legs', 'shoes'].map((p) => pick(ACTOR_MATERIALS[p], rand(MAT_K[p])));
  // The face (actor-faces.js), off the same token. Its layout's age greys the hair wherever the hair
  // is drawn, so the far body and the head agree; the lips' colour comes from the skin.
  const f = actorFace(rand);
  o.hair = faceHair(o.hair, f.layout).map(Math.round);
  o.face = { ...f, makeup: FACE_LAYOUTS[f.layout].makeup, lip: faceLip(o.skin) };
  // What they wear over the trousers close up (figure.js FIGURE_CUTS); the crowd's bake is the coat.
  o.cut = figureCut(rand);
  const [r, g, b] = o.coat;
  const luma = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  o.tone = Math.max(0, Math.min(5, Math.floor(luma * 1.9 * 6)));
  if (ACTOR_BODIES.on) o.body = bodyOf(rand, o.face);
  return o;
}

// ── A pose keyed by hand (client/shared/pose-keys.js, the Broadcast Studio's pose editor) ─────────────
// A clip's pose at a phase as plain data to lay keyed turns on, that pose as skin matrices for a body's
// `posed`, and where its joints are, in the body's own frame (x its left, y up, z its front), for the
// editor's handles and its IK. The renderer's own, so a keyed pose is posed by the same rig as a clip.
export const ACTOR_BONES = BONES.map(([name]) => name);
export function actorPoseAt(name, phase) {
  const clip = clipNamed(name);
  if (clip.walk) solveRoot(clip);
  const P = clip.fn(phaseIn(clip, phase));
  return { r: Float64Array.from(P.r), root: P.root.slice() };
}
// the edits on file, now everything they need is made (_toon, above, is the last of it)
for (const [name, doc] of Object.entries(CLIP_EDITS)) actorClipEdit(name, doc);
export const actorPoseSkin = (pose) => skinMats(fk(pose));
export const actorPoseJoints = (pose) => fk(pose).map((w) => [w[12], w[13], w[14]]);
