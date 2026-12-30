// WAITING AT A BOARD (docs/systems-chess.md, docs/proposals/hd-figure.md "Contact with the furniture"). Somebody sat at a
// chessboard with nothing to move rests on it the way people do: forearms folded along its near edge, chin on a fist, a
// cheek in a palm, hands folded under the chin, one arm on the edge and the other hand in their lap, or sat back with both
// there. Every one is lopsided but the folded arms, and they change it every half minute or so, off their id and the clock.
//
// A hand never goes past the board's rail, the strip between the table's edge and the men. What makes a rest look rested is
// that the weight's on the elbow, so that's what is solved: the elbow goes on the rail, the trunk leans until the shoulder
// is an upper arm's length off it, and the hand comes up to where the chin has got to (restTrunk). The hands are then
// laid by gl/figure-reach.js finishArms, the same as a palm on a bar, once the head has turned to what it's looking at
// (restHands). A move is made over the top of it (`reach`): that hand leaves its rest and comes back to it.
//
// Everything is in the figure's bind space, metres, +x their left, +z in front; `s` is 1 for the left arm and -1 for the right.
import { FIGURE_BONE as BN } from '../figure.js';
import { palmWrist } from './figure-reach.js';

// (`only`: hold everybody in one rest, to look at it: __boardRest.only = 'chin'. `lap`: how far down the thigh a hand in the
// lap lies, and `lapE` where its elbow goes, off the shoulder. Leaning in, that hand is so near the shoulder that the arm
// folds a long way: sent straight out, the elbow was 40 cm from the middle of them and past the side of the chair, so it
// goes back against their side. The hand can't go further down: the table's over it)
export const REST = { on: 1, secs: [17, 33], ease: 1.5, only: null, lap: 0.7, lapE: [0.05, -0.18, -0.13], across: [0.08, 0.72, 0.09] };
if (typeof globalThis !== 'undefined') globalThis.__boardRest = REST;
// how common each is, and which arms are on the board: `s` the leading one, `o` the other
export const RESTS = {
  crossed: { w: 3 }, chin: { w: 2.4 }, cheek: { w: 1.6 }, edge: { w: 2.4 }, folded: { w: 1.6 }, back: { w: 1.6 },
};
const NAMES = Object.keys(RESTS);
const UPARM = 0.29, FOREARM = 0.25, ON = 0.985;   // the arm's own bones, and an elbow with weight on it isn't quite straight under the shoulder
const ELBOW_UP = 0.038;                           // the elbow's joint over what it's resting on
const LEAN = [-0.12, 0.92], HEADS = new Set(['chin', 'cheek', 'folded']);

const roll = (id, n) => {
  let h = 2166136261 ^ n; for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};
const smooth = (x) => { const u = Math.max(0, Math.min(1, x)); return u * u * u * (u * (6 * u - 15) + 10); };
// Which rest slot `q` is: every other one goes round this person's own three (the common ones oftener), and the ones between
// are drawn from what's on neither side of them, so nothing comes twice running and there's no state to keep
const own = (id) => { const key = (k, i) => Math.pow(roll(id, 7 + i), 1 / RESTS[k].w); return NAMES.map((k, i) => [key(k, i), k]).sort((x, y) => y[0] - x[0]).map((x) => x[1]).slice(0, 3); };
function nameAt(id, q) {
  if (REST.only) return REST.only;
  const mine = own(id);
  if (q % 2 === 0) return mine[(q / 2) % 3];
  const not = [mine[((q - 1) / 2) % 3], mine[((q + 1) / 2) % 3]], can = NAMES.filter((k) => !not.includes(k));
  let x = roll(id, 200 + q) * can.reduce((n, k) => n + RESTS[k].w, 0);
  for (const k of can) { x -= RESTS[k].w; if (x <= 0) return k; }
  return can[0];
}
// How `id` is resting at `t` (seconds, a clock everybody shares): a list of { r: { name, s }, w }, the rest they're in
// and the one before it while they change, the weights adding to 1. `reach` ({ side, k }, a man being moved) takes them
// to `ready` as it goes: up off their hand, the other forearm on the edge
export function restAt(id, t, reach = null) {
  const span = REST.secs[0] + (REST.secs[1] - REST.secs[0]) * roll(id, 3), u = (t + roll(id, 5) * 300) / span, n = Math.floor(u);
  const of = (j) => { const q = ((j % 5040) + 5040) % 5040; return { name: nameAt(id, q), s: roll(id, 900 + q) < 0.38 ? 1 : -1 }; };
  const k = smooth((u - n) * span / REST.ease), g = reach && reach.k > 0 ? smooth(reach.k / 0.5) : 0;
  return [{ r: of(n - 1), w: (1 - k) * (1 - g) }, { r: of(n), w: k * (1 - g) }, { r: { name: 'ready', s: reach?.side === 'L' ? -1 : 1 }, w: g }].filter((q) => q.w > 0);
}

// ── small matrix sums (column-major 4x4s, as the skin is) ──
const at = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
const add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k), sub = (a, b) => a.map((v, i) => v - b[i]), mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const len = (a) => Math.hypot(...a), unit = (a) => { const n = len(a) || 1; return a.map((v) => v / n); };
const axis = (m, c, k = 1) => unit([m[c * 4] * k, m[c * 4 + 1] * k, m[c * 4 + 2] * k]);
function turn(M, bones, a, b, ang, p) {
  if (!ang) return;
  const c = Math.cos(ang), s = Math.sin(ang);
  for (const i of bones) {
    const m = (M[i] = Float32Array.from(M[i]));
    for (let k = 0; k < 4; k++) { const A = m[k * 4 + a] - (k === 3 ? p[a] : 0), B = m[k * 4 + b] - (k === 3 ? p[b] : 0); m[k * 4 + a] = c * A - s * B + (k === 3 ? p[a] : 0); m[k * 4 + b] = s * A + c * B + (k === 3 ? p[b] : 0); }
  }
}
const ids = (...n) => n.map((b) => BN[b]);
const HEAD = ids('head'), NECK = ids('neck', 'head'), CHEST = ids('chest', 'neck', 'head', 'uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR'), SPINE = [BN.spine, ...CHEST], HIPS = [BN.pelvis, ...SPINE];
const J = { hips: [0, 0.95, 0], spine: [0, 1.05, 0], chest: [0, 1.22, 0], neck: [0, 1.43, -0.005], head: [0, 1.53, 0.005] };
const SH = (s) => [s * 0.195, 1.39, -0.01], armOf = (s) => (s > 0 ? 'L' : 'R');

// The trunk bent forward `ang`, turned to bring shoulder `s` forward `tw` and tipped `tip` down to that side
function bend(S, ang, s, tw, tip) {
  const M = S.slice();
  // from the hips first (the thighs stay where they are), then up the back
  turn(M, HIPS, 1, 2, ang * 0.36, at(S[BN.pelvis], J.hips));
  const js = at(M[BN.spine], J.spine);
  turn(M, SPINE, 2, 0, -s * tw, js); turn(M, SPINE, 0, 1, -s * tip, js); turn(M, SPINE, 1, 2, ang * 0.32, js);
  turn(M, CHEST, 1, 2, ang * 0.32, at(M[BN.chest], J.chest));
  // and the head brought back up to the board
  turn(M, NECK, 1, 2, -0.2 * ang, at(M[BN.neck], J.neck)); turn(M, HEAD, 1, 2, -0.24 * ang, at(M[BN.head], J.head));
  turn(M, HEAD, 2, 0, 0.7 * s * tw, at(M[BN.head], J.head));
  return M;
}
const TW = { crossed: 0.05, chin: 0.1, cheek: 0.12, edge: 0.2, folded: 0.04, back: 0.08, ready: 0.06 }, TIP = { crossed: 0.02, chin: 0.05, cheek: 0.13, edge: 0.05, folded: -0.02, back: -0.03, ready: 0.03 };

// Where each arm goes in rest `r` with the body posed as `S`: { [s]: { p, f, d, shape, E, lap } }. p the middle of the palm,
// f the way the fingers run, d the way the palm faces, E where the elbow goes
function armsOf(S, r, rail) {
  const { s, name } = r, o = -s, U = [0, 1, 0], R = (x, z, y = 0) => add(add(add(rail.o, rail.X, x), rail.Z, Math.min(z, rail.depth - 0.045)), U, y), out = {};
  const X = rail.X, Z = rail.Z, h = S[BN.head], up = axis(h, 1), fwd = axis(h, 2), side = axis(h, 0);
  // a hand in the lap: on that thigh, `y` down it (bind space: 0.92 is the hip, 0.49 the knee), the fingers in toward the other
  const lap = (q, y = REST.lap) => { const t = S[BN['thigh' + armOf(q)]], sh = at(S[BN['uarm' + armOf(q)]], SH(q)), n = axis(t, 2); return { p: at(t, [q * (0.06 + (0.8 - y) * 0.25), y, 0.088]), f: unit(add(axis(t, 1, -1), axis(t, 0, -q), 0.75)), d: n.map((v) => -v), shape: 'rest', E: add(sh, [q * REST.lapE[0], REST.lapE[1], REST.lapE[2]]), lap: true }; };
  // and laid across it, the hand on the other thigh: with them leaning in, a hand on its own thigh is so near under the
  // shoulder that the elbow has to stick out, past the side of the chair or behind it
  const across = (q) => { const t = S[BN['thigh' + armOf(-q)]], [x, y, z] = REST.across, sh = at(S[BN['uarm' + armOf(q)]], SH(q)), n = axis(t, 2); return { p: at(t, [-q * x, y, z]), f: unit(add(axis(t, 0, -q), axis(t, 1, -1), 0.45)), d: unit(add(n.map((v) => -v), axis(t, 0, -q), 0.15)), shape: 'rest', E: add(sh, [q * REST.lapE[0], REST.lapE[1], REST.lapE[2]]), lap: true }; };
  // a forearm along the rail from an elbow `x` out to that side
  const along = (q, x, z, y, shape) => ({ p: R(q * (x - 0.315), z + 0.035, y), f: unit(add(add([0, 0, 0], X, -q), Z, 0.12)), d: [0, -1, 0], shape, E: R(q * x, z, ELBOW_UP + y * 0.3) });
  // a hand that comes up to the head at `c`, its elbow found along the rail so the forearm's own length gets there
  // (the elbow goes on the rail under their shoulder, as far as there's rail)
  const upTo = (q, c, f0, d0, shape, near) => {
    const v = sub(at(S[BN['uarm' + armOf(q)]], SH(q)), rail.o), z = Math.max(0.025, Math.min(rail.depth - 0.045, v[0] * Z[0] + v[1] * Z[1] + v[2] * Z[2] + 0.01));
    let f = f0, E = R(q * 0.16, z, ELBOW_UP), p = c;
    for (let i = 0; i < 4; i++) {
      p = add(c, f, -near);
      const W = palmWrist(q, p, f, d0(f)), v = sub(W, E), a = v[0] * X[0] + v[1] * X[1] + v[2] * X[2], off2 = Math.max(0, len(v) ** 2 - a * a), dx = Math.sqrt(Math.max(0, FOREARM * FOREARM - off2));
      const w = sub(W, rail.o), wx = w[0] * X[0] + w[1] * X[1] + w[2] * X[2];
      E = R(Math.max(0.05, Math.min(0.27, q * wx + dx)) * q, z, ELBOW_UP);
      f = unit(mix(f0, unit(sub(W, E)), 0.75));
    }
    return { p, f, d: d0(f), shape, E };
  };
  if (name === 'back') { out[s] = lap(s, 0.66); out[o] = lap(o, 0.755); }
  else if (name === 'edge') { out[s] = along(s, 0.23, 0.03, 0, 'loose'); out[o] = across(o); }
  else if (name === 'ready') { out[s] = along(s, 0.24, 0.03, 0, 'loose'); out[o] = { ...along(o, 0.27, 0.02, 0.01, 'loose'), p: R(o * 0.19, 0.03, 0.01), f: unit(add(add([0, 0, 0], X, -o * 0.6), Z)), E: R(o * 0.27, -0.16, -0.02) }; }
  else if (name === 'crossed') { out[s] = along(s, 0.225, 0.012, 0.05, 'rest'); out[o] = along(o, 0.225, 0.07, 0, 'loose'); }
  else if (name === 'chin') {
    const c = at(h, [s * 0.008, 1.512, 0.074]);
    out[s] = upTo(s, c, unit(add([0, 1, 0], X, -s * 0.2)), () => unit(add(Z.map((v) => -v), X, -s * 0.55)), 'fist', 0.05);
    out[o] = along(o, 0.265, 0.03, 0, 'loose');
  } else if (name === 'cheek') {
    const c = at(h, [s * 0.062, 1.545, 0.058]);
    out[s] = upTo(s, c, unit(add(add(up, fwd, -0.12), side, s * 0.1)), () => unit(add(side.map((v) => -v * s), fwd, -0.35)), 'loose', 0.045);
    out[o] = across(o);
  } else if (name === 'folded') {
    const c = at(h, [0, 1.508, 0.088]);
    for (const q of [s, o]) out[q] = upTo(q, add(c, X, q * 0.02), unit(add(add([0, 1, 0], Z, 0.12), X, -q * 0.3)), () => unit(add(X.map((v) => -v * q), Z, -0.25)), 'clasp', 0.035);
  }
  return out;
}
// How far the trunk leans in rest `r`: what brings the shoulder an upper arm off its elbow and, with a hand at the head,
// the wrist a forearm off it. (A little against leaning at all, so of two that do as well it's the easier. With a hand at
// the head they lean SETTLE further than that: the head comes up again to look at the board, and took the elbow with it)
const SETTLE = 0.022;
function leanFor(S, r, rail) {
  if (r.name === 'back') return -0.06;
  const L = armOf(r.s), up = HEADS.has(r.name), off = (ang) => {
    const M = bend(S, ang, r.s, TW[r.name], TIP[r.name]), q = armsOf(M, r, rail)[r.s], e = len(sub(at(M[BN['uarm' + L]], SH(r.s)), q.E)) - UPARM * ON + (up ? SETTLE : 0), w = up ? len(sub(palmWrist(r.s, q.p, q.f, q.d), q.E)) - FOREARM + SETTLE : 0;
    return (e > 0 || up ? e * e : 0) + w * w + 2e-4 * ang * ang;
  };
  let best = [Infinity, 0];
  for (let x = LEAN[0]; x <= LEAN[1] + 1e-6; x += 0.08) { const v = off(x); if (v < best[0]) best = [v, x]; }
  let lo = Math.max(LEAN[0], best[1] - 0.08), hi = Math.min(LEAN[1], best[1] + 0.08);
  for (let i = 0; i < 7; i++) { const p = lo + (hi - lo) * 0.382, q = lo + (hi - lo) * 0.618; if (off(p) < off(q)) hi = q; else lo = p; }
  return (lo + hi) / 2;
}
// The body posed as `S`, its trunk as the rest wants it, `w` of the way (a copy). `rail`: { o, X, Z, depth }, the table's
// near edge in front of their middle at the height of its top, along it to their left, in over it, and how far in the men start
export function restTrunk(S, plan, rail, w = 1) {
  if (!(w > 0)) return S;
  let ang = 0, tw = 0, tip = 0;
  for (const { r, w: k } of plan) { ang += k * leanFor(S, r, rail); tw += k * r.s * TW[r.name]; tip += k * r.s * TIP[r.name]; }
  return bend(S, ang * w, 1, tw * w, tip * w);
}
// The hands for finishArms' `touch`: { L: [...], R: [...] }, what each rest in the plan wants of it, laid on in turn, each
// weighed so the whole comes to the plan's own weights. A hand on its way between the lap and the board goes back off the
// edge and over it, never through it
export function restHands(S, plan, rail, w = 1) {
  const out = { L: [], R: [] };
  if (!(w > 0)) return out;
  const arms = plan.map((q) => armsOf(S, q.r, rail));
  for (const s of [1, -1]) {
    const lap = plan.reduce((n, q, i) => n + (arms[i][s].lap ? q.w : 0), 0), over = Math.sin(Math.PI * Math.min(1, lap));
    // (well back off the edge if it's going out over the table, hardly at all on its way up to the chin)
    const far = arms.reduce((n, a) => (a[s].lap ? n : Math.max(n, a[s].p.reduce((d, v, j) => d + (v - rail.o[j]) * rail.Z[j], 0))), 0), back = 0.1 * Math.max(0.2, Math.min(1, far / 0.05));
    let rest = 1;
    for (let i = plan.length - 1; i >= 0; i--) {
      const a = arms[i][s], W = plan[i].w * w;
      out[armOf(s)].unshift({ p: add(add(a.p, rail.Z, -back * over), [0, 1, 0], 0.06 * over), f: a.f, d: a.d, shape: a.shape, E: a.E, w: rest > 1e-6 ? Math.min(1, W / rest) : 1 });
      rest -= W;
    }
  }
  return out;
}

// IN A CHAIR WITH ARMS (an armchair, a wingback, a sofa's end, a chesterfield). A forearm on an armrest is an elbow on it
// too, with the hand out in front along the top: laid on from the hand alone, the elbow was left in under the body or
// behind it and the forearm stuck out sideways. An armrest's usually lower than an elbow hangs, so they lean onto it: onto
// one of them, the other hand in their lap, or sit up with a hand on each, or neither, and change every half minute or so.
// An arm of the chair too far out, too low or too high for that elbow is left alone, and the hand stays where the clip
// has it, in the lap: `ease` is how that comes and goes, so nothing's let go of in a frame.
export const ARMREST = { on: 1, secs: [24, 46], ease: 1.6, tip: 0.28, only: null };
if (typeof globalThis !== 'undefined') globalThis.__armRest = ARMREST;
const ARM_RESTS = { lean: 4, both: 2.5, lap: 1.5 };
// how `id` has their arms on it at `t`: a list of { r: { name, s }, w }, as restAt gives. They favour a side
export function armRestAt(id, t) {
  const A = ARMREST, span = A.secs[0] + (A.secs[1] - A.secs[0]) * roll(id, 13), u = (t + roll(id, 15) * 300) / span, n = Math.floor(u), names = Object.keys(ARM_RESTS);
  const draw = (q, not) => { const can = names.filter((k) => k !== not); let x = roll(id, 400 + q) * can.reduce((m, k) => m + ARM_RESTS[k], 0); for (const k of can) { x -= ARM_RESTS[k]; if (x <= 0) return k; } return can[0]; };
  const of = (j) => { const q = ((j % 5040) + 5040) % 5040; return { name: A.only || (q % 2 ? 'lean' : draw(q, 'lean')), s: roll(id, 600 + q) < (roll(id, 17) < 0.5 ? 0.25 : 0.75) ? 1 : -1 }; };
  const k = smooth((u - n) * span / A.ease);
  return [{ r: of(n - 1), w: 1 - k }, { r: of(n), w: k }].filter((q) => q.w > 0);
}
// the trunk tipped `tip` over to side `s`, the head kept nearer upright
function tipped(S, s, tip) {
  if (!tip) return S;
  const M = S.slice();
  turn(M, SPINE, 0, 1, -s * tip * 0.55, at(S[BN.spine], J.spine)); turn(M, CHEST, 0, 1, -s * tip * 0.45, at(M[BN.chest], J.chest));
  turn(M, NECK, 0, 1, s * tip * 0.35, at(M[BN.neck], J.neck)); turn(M, HEAD, 0, 1, s * tip * 0.25, at(M[BN.head], J.head));
  return M;
}
// Where arm `s` goes on armrest `a` ({ o, X, Z, half, front }: the middle of its top beside them, their left, in front of
// them, half its width and how far in front of `o` it ends) with the body as `S`, and how good that is (`w`, 0 to 1)
function onArm(S, s, a) {
  const Sh = at(S[BN['uarm' + armOf(s)]], SH(s)), d = sub(a.o, Sh), dt = (v, u) => v[0] * u[0] + v[1] * u[1] + v[2] * u[2];
  const mid = dt(d, a.X) * s, dy = d[1] + ELBOW_UP, z0 = dt(d, a.Z);
  // the elbow as near under the shoulder as the armrest goes, and forward till it's an upper arm away
  const lat = Math.max(mid - a.half + 0.025, Math.min(mid + a.half - 0.025, 0.09)), R2 = (UPARM * ON) ** 2, rem = R2 - lat * lat - dy * dy;
  const z = Math.max(-0.09, Math.min(rem > 0 ? Math.min(0.15, Math.sqrt(rem)) : 0, z0 + a.front - 0.3)), err = Math.hypot(lat, dy, z) - UPARM * ON;
  const W = (x, y, q) => add(add([Sh[0], Sh[1] + y, Sh[2]], a.X, x * s), a.Z, q), over = Math.max(0, err);
  const w = (1 - smooth((over - 0.025) / 0.04)) * (1 - smooth((lat - 0.2) / 0.06)) * smooth((lat + 0.06) / 0.05) * (1 - smooth((dy + 0.08) / 0.08));
  return { p: W(lat + (mid - lat) * 0.6, d[1], z + 0.31), f: unit(add(a.Z, a.X, -s * 0.16)), d: [0, -1, 0], shape: 'rest', E: W(lat, dy, z), err, w };
}
// The body as `S` leant onto the armrest it's leaning on, `w` of the way, and each arm's own weight: { S, w: { L, R } }.
// `arms`: { L?, R? }, the armrests there are
export function armTrunk(S, plan, arms, w = 1) {
  let M = S;
  const out = { L: 0, R: 0 };
  for (const { r, w: k } of plan) {
    if (r.name === 'lap') continue;
    // (the side they'd lean on with nothing there, or nothing they could reach: the other)
    const can = (s) => (arms[armOf(s)] ? s : 0), s = can(r.s) || can(-r.s);
    if (r.name === 'both') { for (const q of [1, -1]) if (can(q)) out[armOf(q)] += k * onArm(S, q, arms[armOf(q)]).w; continue; }
    const cost = (tip) => { const e = onArm(tipped(S, s, tip), s, arms[armOf(s)]).err; return (e > 0 ? e * e : 0) + 2e-3 * tip * tip; };
    let lo = 0, hi = ARMREST.tip;
    for (let i = 0; i < 10; i++) { const p = lo + (hi - lo) * 0.382, q = lo + (hi - lo) * 0.618; if (cost(p) < cost(q)) hi = q; else lo = p; }
    const tip = (lo + hi) / 2, good = onArm(tipped(S, s, tip), s, arms[armOf(s)]).w;
    out[armOf(s)] += k * good;
    M = tipped(M, s, tip * k * good * w);
  }
  return { S: M, w: out };
}
// The hands for finishArms' `touch`, with the body leant and its head turned (`S`)
export function armHands(S, arms, ws, w = 1) {
  const out = {};
  for (const s of [1, -1]) { const L = armOf(s); if (arms[L] && ws[L] * w > 0.001) out[L] = { ...onArm(S, s, arms[L]), w: ws[L] * w }; }
  return out;
}
