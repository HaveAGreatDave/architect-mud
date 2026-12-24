// PROPORTIONS: each person's own leg length and torso length, for the close-up figure (docs/proposals/hd-figure.md,
// "Proportions").
//
// Everybody shares one skeleton (figure.js FIGURE_BONES) and one bind space, and everything laid out in it stays put:
// the face's and the clothes' paint in gl/figure-hd.js, the fitted body's tables, the hands' joints and the crowd's
// bake, which pairs every build vertex for vertex. So a person's legs and torso aren't built longer. They're made
// longer on the posed bones, as the head's size is (room-people.js HEAD_K): each thigh and shin is stretched along its
// own length about its joint, the waist along its own, and whatever hangs off them carried along. The mesh,
// its key and its paint don't change, and paint stretched with the skin it's on can't slide off it.
// gl/figure-hd.js skins with dual quaternions, which hold a turn and one scale, so it reads a bone's stretch along bind
// Y off the matrix's second column and lays it on before the turn (boneDQ). Every row this makes is a turn, a scale and
// that stretch, and nothing else: scripts/shapes/figure-proportion.mjs holds it.
//
// The legs are worked out so the feet stay where the clip put them. Standing, the hips go up by the legs' extra length
// over the planted foot, and each knee is solved again on its longer bones between the hip and the ankle, so a walk's
// stride, a planted foot (actor-plant.js) and the gates on them hold whatever the legs are. Sitting, the hips stay on
// the seat and the knees come up. Lying, the hips go up the bed and room-people.js moves the body back down it by as
// much, so the head stays on the pillow.
//
// `legLen` and `torsoLen` are in the figure's key (lookOf): rolled off the id on slots 131 to 134, scaled by a build's
// `legLen` and `torsoLen`, or set by flags.figure.leg_length and .torso_length. figureKey leaves them out, since the
// mesh is the same: only the pose reads them.
import { FIGURE_BONES } from './figure.js';

// `legs` and `torso` are the middle of the roll, `spread` how far either way it goes (two rolls averaged, so most people
// are near the middle). Measured against the target sheet (docs/reference/concept-art.md) on 2026-12-22: the figure
// stood 8.15 heads tall with its crotch at 0.45 of its height; the sheet's people are 8.6 heads with it at 0.53, and a
// real man has it at about 0.48. At these it's 8.5 heads and 0.49, and the man stands 1.78 m to the crown, where he
// was 1.71 under a base figure of 1.776 (FIGURE_CROWN). `on` 0 is the old figure, for an A/B.
export const PROPORTION = { on: 1, legs: 1.1, legsSpread: 0.04, torso: 0.97, torsoSpread: 0.03 };
const LEG_RANGE = [0.85, 1.25], TORSO_RANGE = [0.85, 1.15];
const clamp = (x, [a, b]) => Math.max(a, Math.min(b, x));
const r2 = (x) => Math.round(x * 100) / 100;
const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(+v) ? null : +v);

// A person's two lengths: `R` their rand (room-people.js rand(id)), `fg` their settled look (flags.figure), `B` their
// build's row (figure.js SCULPT_BUILDS). 1 and 1 is the figure as it was before.
export function proportionOf(R, fg = null, B = null) {
  if (!PROPORTION.on) return { legLen: 1, torsoLen: 1 };
  const L = num(fg?.leg_length), T = num(fg?.torso_length);
  return {
    legLen: r2(clamp(L ?? PROPORTION.legs * (B?.legLen ?? 1) + PROPORTION.legsSpread * (R(131) + R(132) - 1), LEG_RANGE)),
    torsoLen: r2(clamp(T ?? PROPORTION.torso * (B?.torsoLen ?? 1) + PROPORTION.torsoSpread * (R(133) + R(134) - 1), TORSO_RANGE)),
  };
}

// ── The skeleton at rest ─────────────────────────────────────────────────────────────────────────────────────────
const BI = {};
FIGURE_BONES.forEach((b, i) => { BI[b[0]] = i; });
const NB = FIGURE_BONES.length;
const JNT = [];
FIGURE_BONES.forEach(([, p, o], i) => { JNT[i] = p < 0 ? o.slice() : [JNT[p][0] + o[0], JNT[p][1] + o[1], JNT[p][2] + o[2]]; });
const KIDS = FIGURE_BONES.map((_, i) => FIGURE_BONES.map((b, j) => (b[1] === i ? j : -1)).filter((j) => j >= 0));
const below = (i) => [i, ...KIDS[i].flatMap(below)];
const SIDES = ['L', 'R'].map((s) => ({ thigh: BI['thigh' + s], shin: BI['shin' + s], foot: BI['foot' + s], toe: BI['toe' + s] }));
const LEG = new Set(SIDES.flatMap((s) => [s.thigh, s.shin, s.foot, s.toe]));
// the torso's length, from the waist joint to the neck's, and the waist's own
const TORSO_SPAN = JNT[BI.neck][1] - JNT[BI.spine][1], WAIST_SPAN = JNT[BI.chest][1] - JNT[BI.spine][1];
// The legs' extra length is shared 30% to the thighs and 70% to the shins. Every part round the crotch (the torso's
// skin, a trouser's seat, a skirt) is weighted mostly to the pelvis down to 0.80 m, and a leg (skin or trouser) wholly
// to its thigh, so a thigh stretched about the hip pulls the top of the leg down off the seat: at a tenth longer, a
// centimetre's gap at the crotch and a step round the outside of the thigh. So the thigh stretches about the middle of
// that band (THIGH_AT), where the two disagree least, and less than the shin, whose blends at the knee and the ankle
// agree part to part. Measured on the man in his cargo trousers (2026-12-22).
const THIGH_SHARE = 0.3;
export const THIGH_AT = 0.85;
const HIP_Y = JNT[BI.thighL][1], ANKLE_Y = JNT[BI.footL][1];
// (the knee's and the waist's heights, for gl/figure-hd.js: a skirt's hang and an open front's are stretched as the
// skin under them is)
export const KNEE_Y = JNT[BI.shinL][1], WAIST_Y = [JNT[BI.spine][1], JNT[BI.chest][1]];
const LEG_SPAN = HIP_Y - ANKLE_Y;

// ── 4×4 column-major (element row r, column c at m[c * 4 + r]), bind space into the body's frame ─────────────────────
const cp = (m) => (m instanceof Float32Array ? new Float32Array(m) : Float64Array.from(m));
const pt = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return mul(a, 1 / l); };
// m times a stretch by k along bind Y about the height y (every rest rotation is the identity, so a bone's own length
// runs along bind Y: the legs hang straight down and the spine stands straight up)
function stretch(m, y, k) {
  for (let r = 0; r < 3; r++) { m[12 + r] += (1 - k) * y * m[4 + r]; m[4 + r] *= k; }
  return m;
}
function move(m, d) { for (let r = 0; r < 3; r++) m[12 + r] += d[r]; return m; }
// the turn taking unit a onto unit b the shortest way (Rodrigues), as a 3×3 row-major
function turnOnto(a, b) {
  const v = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], c = dot(a, b);
  if (c < -0.9999) return [1, 0, 0, 0, 1, 0, 0, 0, 1];   // (a knee can't fold right back on itself)
  const k = 1 / (1 + c);
  return [
    1 - k * (v[1] * v[1] + v[2] * v[2]), k * v[0] * v[1] - v[2], k * v[0] * v[2] + v[1],
    k * v[0] * v[1] + v[2], 1 - k * (v[0] * v[0] + v[2] * v[2]), k * v[1] * v[2] - v[0],
    k * v[0] * v[2] - v[1], k * v[1] * v[2] + v[0], 1 - k * (v[0] * v[0] + v[1] * v[1]),
  ];
}
// m turned by R about the point p
function turnAbout(m, R, p) {
  for (let c = 0; c < 4; c++) {
    const x = c === 3 ? m[12] - p[0] : m[c * 4], y = c === 3 ? m[13] - p[1] : m[c * 4 + 1], z = c === 3 ? m[14] - p[2] : m[c * 4 + 2];
    for (let r = 0; r < 3; r++) m[c * 4 + r] = R[r * 3] * x + R[r * 3 + 1] * y + R[r * 3 + 2] * z + (c === 3 ? p[r] : 0);
  }
  return m;
}

// The posed skin matrices `S` (bind space into the body's frame, Y up, as actorSkinAt gives them) with the legs `kl`
// and the torso `kt` times their length. `how` is 'stand', 'sit' or 'lie'. Returns a new array (the matrices it
// changes are new too; a clip's frame may be shared) with `raise`: how far the hips went up the body's Y.
export function proportionBones(S, kl = 1, kt = 1, how = 'stand') {
  const M = Array.from(S);
  M.raise = 0;
  if (!(Math.abs(kl - 1) > 1e-4) && !(Math.abs(kt - 1) > 1e-4)) return M;
  // THE TORSO: the waist (the spine bone) takes the whole change, and the chest, the neck and both arms, with all they
  // carry, move with its top. Stretching the chest as well moved a shirt's shoulders off the arms under them: at 0.92
  // the deltoids stood through a vest's straps.
  if (Math.abs(kt - 1) > 1e-4) {
    const sp = BI.spine, ch = BI.chest;
    const ms = stretch(cp(M[sp]), JNT[sp][1], 1 + ((kt - 1) * TORSO_SPAN) / WAIST_SPAN);
    const d = sub(pt(ms, JNT[ch]), pt(M[sp], JNT[ch]));
    for (const b of below(ch)) M[b] = move(cp(M[b]), d);
    M[sp] = ms;
  }
  if (!(Math.abs(kl - 1) > 1e-4)) return M;
  // THE LEGS: where the pose has the hips, knees and ankles, and each bone's own stretch
  const at = SIDES.map((s) => ({ H: pt(M[s.thigh], JNT[s.thigh]), K: pt(M[s.shin], JNT[s.shin]), A: pt(M[s.foot], JNT[s.foot]) }));
  const extra = (kl - 1) * LEG_SPAN, kT = 1 + (THIGH_SHARE * extra) / (HIP_Y - KNEE_Y), kS = 1 + ((1 - THIGH_SHARE) * extra) / (KNEE_Y - ANKLE_Y);
  // (stretched about THIGH_AT, a thigh's own top stands this much over the pelvis's hip)
  const lift = (kT - 1) * (HIP_Y - THIGH_AT);
  // the hips go up by the extra length over the ankle that's furthest under them (the leg standing on the floor), or
  // not at all on a seat. A kneeling leg's shin is flat, so only its thigh counts: the knee stays on the floor.
  const raise = how === 'sit' ? 0 : (kl - 1) * Math.max(...at.map((q) => q.H[1] - q.A[1])) - lift;
  M.raise = raise;
  const up = [0, raise, 0];
  for (let b = 0; b < M.length; b++) if (b < NB && !LEG.has(b) && M[b]) M[b] = move(cp(M[b]), up);
  SIDES.forEach((s, i) => {
    const { H: H0, K: K0, A: A0 } = at[i];
    const mt = move(stretch(cp(M[s.thigh]), THIGH_AT, kT), up), H = pt(mt, JNT[s.thigh]), Kt = pt(mt, JNT[s.shin]);
    const a = len(sub(Kt, H)), b = kS * len(sub(A0, K0));
    // the ankle stays put, unless the longer leg can't reach it (it then goes as near as it can, foot and all)
    let A = A0, v = sub(A0, H), d = len(v);
    const dHi = (a + b) * 0.9995, dLo = Math.abs(a - b) + 1e-4;
    if (d > dHi || d < dLo) { const dd = d > dHi ? dHi : dLo; A = add(H, mul(v, dd / (d || 1))); v = sub(A, H); d = dd; }
    const u = mul(v, 1 / d);
    // the knee bends the way the pose bent it: off the line from the hip to the ankle as it was, or forward along the
    // thigh's own Z if the leg was straight
    const u0 = unit(sub(A0, H0)), kh = sub(K0, H0);
    let w = sub(kh, mul(u0, dot(kh, u0)));
    if (len(w) < 1e-4) w = [M[s.thigh][8], M[s.thigh][9], M[s.thigh][10]];
    w = sub(w, mul(u, dot(w, u)));
    w = len(w) < 1e-6 ? [0, 0, 1] : unit(w);
    const x = (a * a - b * b + d * d) / (2 * d), K = add(H, add(mul(u, x), mul(w, Math.sqrt(Math.max(0, a * a - x * x)))));
    M[s.thigh] = turnAbout(mt, turnOnto(unit(sub(Kt, H)), unit(sub(K, H))), H);
    M[s.shin] = turnAbout(move(stretch(cp(M[s.shin]), KNEE_Y, kS), sub(K, K0)), turnOnto(unit(sub(A0, K0)), unit(sub(A, K))), K);
    if (A !== A0) { const sh = sub(A, A0); for (const f of [s.foot, s.toe]) M[f] = move(cp(M[f]), sh); }
  });
  return M;
}

// The posed legs with each foot moved up the body's Y (`dyL`, `dyR`, metres as posed; down if negative) and its knee
// solved again between the hip and the ankle, bent the way the pose bent it. For somebody sat down and scaled to
// their height about the seat (room-people.js figurePeople): a tall body's feet would go through the floor and a short
// one's hang over it, so each foot is put where the scale brings it back to the floor. A leg that can't reach goes as
// near as it can. Returns a new array, `raise` carried over.
export function feetBy(S, dyL = 0, dyR = 0) {
  const M = Array.from(S);
  M.raise = S.raise || 0;
  SIDES.forEach((s, i) => {
    const dy = i ? dyR : dyL;
    if (!(Math.abs(dy) > 1e-4) || !M[s.thigh] || !M[s.shin] || !M[s.foot]) return;
    const H = pt(M[s.thigh], JNT[s.thigh]), K0 = pt(M[s.shin], JNT[s.shin]), A0 = pt(M[s.foot], JNT[s.foot]);
    const a = len(sub(K0, H)), b = len(sub(A0, K0));
    let A = [A0[0], A0[1] + dy, A0[2]], v = sub(A, H), d = len(v);
    const dHi = (a + b) * 0.9995, dLo = Math.abs(a - b) + 1e-4;
    if (d > dHi || d < dLo) { const dd = d > dHi ? dHi : dLo; A = add(H, mul(v, dd / (d || 1))); v = sub(A, H); d = dd; }
    const u = mul(v, 1 / d), u0 = unit(sub(A0, H)), kh = sub(K0, H);
    let w = sub(kh, mul(u0, dot(kh, u0)));
    if (len(w) < 1e-4) w = [M[s.thigh][8], M[s.thigh][9], M[s.thigh][10]];
    w = sub(w, mul(u, dot(w, u)));
    w = len(w) < 1e-6 ? [0, 0, 1] : unit(w);
    const x = (a * a - b * b + d * d) / (2 * d), K = add(H, add(mul(u, x), mul(w, Math.sqrt(Math.max(0, a * a - x * x)))));
    M[s.thigh] = turnAbout(cp(M[s.thigh]), turnOnto(unit(kh), unit(sub(K, H))), H);
    M[s.shin] = turnAbout(move(cp(M[s.shin]), sub(K, K0)), turnOnto(unit(sub(A0, K0)), unit(sub(A, K))), K);
    const sh = sub(A, A0);
    for (const f of [s.foot, s.toe]) if (M[f]) M[f] = move(cp(M[f]), sh);
  });
  return M;
}
