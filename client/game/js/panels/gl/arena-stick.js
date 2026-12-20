// GLASS 2 · A CLUSTER PUCK PLAYER'S STICK.
//
// A one-piece composite stick as a pro carries one today, built from the rink rig's three stick points: the butt
// (the figure's, rink/figure-rig.js J.figStick.butt, or the rig's J[18]), the heel J[19] and the toe J[20]. It's a
// pure function of those points and the player's look, so the same stick comes out on every screen and in the gate.
//
//   · THE SHAFT is a rounded rectangle, about an inch by three quarters, its wide faces parallel to the blade's, and
//     narrows through the last nine inches into the hosel, which runs down into the blade's heel.
//   · THE BLADE stands on the line from the heel to the toe: its bottom edge runs along that line, and its farthest
//     point along it is the toe. It's cupped (the curve, deepest a third to three quarters of the way out), its face
//     opens toward the toe, and its toe is round or square. The forehand side is the cupped one, so a left shot and
//     a right shot are mirrored (look.hand).
//   · THE TAPE: cloth tape spiralled round the blade from heel to toe (or most of the way), its seams slanting across
//     each face; a tape knob at the butt with a grip below it, smooth or a candy cane; the club's colours as a band
//     under the grip, and the maker's wordmark low on the shaft.
//
// The play reads only the blade, so the blade stays where the heel and toe say: scripts/shapes/arena-smoke.mjs holds
// its bottom edge on that line and its toe on the toe.
//
// Levels (`det`, the arena's body detail): 0 at the broadcast's wide shot, a box of a shaft and a blade of a few
// quads with the tape as colour (about 110 triangles); 1 near, with the tape's seams (about 600); 2 close up, with
// the grip's wraps standing proud, puck marks on white tape and the wordmark (about 1,800).
//
// ⚠ NOTHING HERE TOUCHES WEBGL. It writes triangles into a batch laid out as gl/arena-mesh.js's (STICK_STRIDE floats a
// vertex: position, normal, RGBA, uv, texture weight; a weight of -1 is left out of the ink pass). The layout is
// repeated here rather than imported so the two files don't import each other; the arena smoke holds them equal.

import { rng, hash } from '../rink/util.js';

export const STICK_STRIDE = 13;

// ── the curves ───────────────────────────────────────────────────────────────────────────────────────────────────
// Shaped after four common retail patterns, named in brackets; the numbers are typical ones, not a maker's published
// figures (none could be fetched; the stick's length and blade limits are the rulebook's, docs/reference/bibliography.md
// #hockey-gear). In feet: `depth` the
// cup at its deepest, measured from a straight edge laid heel to toe; `at` where along the blade that is (0 the heel,
// 1 the toe); `open` how far the face is laid back at the toe (the top edge's lean per foot of height); `toe` round or
// square; `hH` and `hT` the blade's height at the heel and the toe.
export const STICK_CURVES = {
  // a mid curve with an open face and a round toe, the league's commonest (a P92)
  mid: { depth: 0.042, at: 0.5, open: 0.14, toe: 'round', hH: 0.22, hT: 0.265 },
  // a mid-heel curve, a little shallower and closer (a P88)
  midHeel: { depth: 0.04, at: 0.4, open: 0.1, toe: 'round', hH: 0.225, hT: 0.25 },
  // a toe curve, deep and open near the end of the blade, for pulling the puck in and shooting off the toe (a P28)
  toe: { depth: 0.058, at: 0.72, open: 0.22, toe: 'round', hH: 0.215, hT: 0.28 },
  // a heel curve with a square toe and a nearly closed face, a defenceman's (a P02)
  heel: { depth: 0.031, at: 0.3, open: 0.05, toe: 'square', hH: 0.225, hT: 0.245 },
};
// the exponent that puts sin(pi x^k)'s peak at `at`
for (const c of Object.values(STICK_CURVES)) c.k = Math.log(0.5) / Math.log(c.at);
const CURVE_ODDS = [['mid', 0.5], ['midHeel', 0.25], ['toe', 0.15], ['heel', 0.1]];

// The tape spirals round the blade this far each turn (feet): inch-wide cloth tape, overlapped.
const TAPE_PITCH = 0.072;
// The candy cane's turn down the grip, and how much of it is tape.
const CANE_PITCH = 0.085, CANE_TAPE = 0.62;
// The shaft's cross-section, as a superellipse of this power (2 an ellipse, higher squarer), and its half-width and
// half-thickness against the radius the figure's fist closes round (gl/arena-mesh.js STICK_R).
const SHAFT_P = 5, SHAFT_W = 1.2, SHAFT_T = 0.86;
// The hosel: how far up the shaft it starts narrowing (feet), and its half-width and half-thickness where it meets
// the blade.
const HOSEL_L = 0.62, HOSEL_W = 0.058, HOSEL_T = 0.0195;
// The blade's half-thickness at the heel and the toe (feet).
const BLADE_TH = [0.02, 0.011];
// a puck's mark on white tape
const MARK = [0.33, 0.34, 0.37, 1];

const _rgb = new Map();
function rgb(hex) {
  let c = _rgb.get(hex);
  if (c) return c;
  const s = String(hex || '#808080').replace('#', ''), n = parseInt(s.length === 3 ? s.replace(/./g, '$&$&') : s, 16);
  c = Number.isFinite(n) ? [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1] : [0.5, 0.5, 0.5, 1];
  _rgb.set(hex, c);
  return c;
}
const shade = (c, k) => (k >= 0 ? [c[0] + (1 - c[0]) * k, c[1] + (1 - c[1]) * k, c[2] + (1 - c[2]) * k, 1] : [c[0] * (1 + k), c[1] * (1 + k), c[2] * (1 + k), 1]);
const blend = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, 1];
const light = (c) => c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15 > 0.55;

// ── his stick ────────────────────────────────────────────────────────────────────────────────────────────────────
// A player's stick by his name (or seed), his shot and his club: the same man carries the same stick all game.
// `o` is the body's options (rink/hud.js bodyOpts): name, seed, hand ('L' or 'R'), kit. `curve` names one of
// STICK_CURVES to override his own.
const _looks = new Map();
export function stickLook(o, curve = null) {
  const kit = o.kit || {}, key = `${o.name ?? ''}|${o.seed ?? ''}|${o.hand ?? ''}|${kit.jersey ?? ''}|${kit.trim ?? ''}|${curve ?? ''}`;
  let L = _looks.get(key);
  if (L) return L;
  const r = rng(hash('stick:' + (o.name ?? o.seed ?? 0)));
  const pick = (list) => { let x = r() * list.reduce((a, e) => a + e[1], 0); for (const e of list) if ((x -= e[1]) < 0) return e[0]; return list[list.length - 1][0]; };
  const jersey = rgb(kit.jersey || '#c8102e'), trim = rgb(kit.trim || '#f2f2f2');
  // (his own curve is drawn either way, so an override changes nothing else about his stick)
  const own = pick(CURVE_ODDS), cname = curve && STICK_CURVES[curve] ? curve : own;
  const sh = pick([['#17181c', 45], ['#2e3138', 15], ['#e4e6e9', 12], ['#1c2a48', 8], ['kit', 12], ['#9aa1a9', 8]]);
  const shaft = sh === 'kit' ? jersey : rgb(sh);
  const acc = pick([['#c9a24a', 30], ['#b5d33c', 15], ['#c3c9d0', 20], ['#d23a2e', 15], ['kit', 20]]);
  let accent = acc === 'kit' ? trim : rgb(acc);
  // (an accent the shaft would swallow takes the other end of the scale)
  if (light(accent) === light(shaft) && Math.abs(accent[0] + accent[1] + accent[2] - shaft[0] - shaft[1] - shaft[2]) < 0.9) accent = light(shaft) ? rgb('#1b1c20') : rgb('#d9dde2');
  const tp = pick([['#efeee8', 50], ['#1a1a1d', 40], ['kit', 5], ['#9ea3aa', 5]]);
  const tape = tp === 'kit' ? jersey : rgb(tp);
  const kn = pick([['#efeee8', 45], ['#1a1a1d', 45], ['kit', 10]]);
  const knob = kn === 'kit' ? jersey : rgb(kn);
  // the tape's wraps, and puck marks on it if it shows them
  const marks = [];
  if (light(tape)) for (let i = 0, n = 3 + Math.floor(r() * 4); i < n; i++) marks.push([0.2 + r() * 0.6, 0.12 + r() * 0.45, 0.008 + r() * 0.014, (r() - 0.5) * 0.8]);
  // the wordmark: glyph blocks along 0..1 of its run
  const word = [];
  for (let q = 0, n = 0; q < 0.92 && n < 12; n++) { const w = 0.05 + r() * 0.07; word.push([q, Math.min(1, q + w)]); q += w + (r() < 0.15 ? 0.07 : 0.025); }
  L = {
    hand: o.hand === 'R' ? 'R' : 'L', curve: cname, cv: STICK_CURVES[cname],
    shaft, accent, panel: blend(shaft, accent, 0.35),
    // the blade's own colour under the tape, and the hosel's: a light shaft keeps a dark blade
    core: blend(shaft, rgb('#141518'), light(shaft) ? 1 : 0.6),
    tape, seam: light(tape) ? shade(tape, -0.3) : shade(tape, 0.22), wear: light(tape) ? rgb('#9b9fa6') : rgb('#4a4d53'),
    knob, cane: r() < 0.45, grip: 0.32 + r() * 0.33,
    band: r() < 0.75 ? [trim, jersey] : null, lower: r() < 0.45,
    // how much of the blade is taped, heel to toe as a share of it
    cover: pick([[[0.01, 0.985], 60], [[0.1, 0.88], 25], [[0, 0.7], 15]]),
    marks, word,
  };
  if (_looks.size > 512) _looks.clear();
  _looks.set(key, L);
  return L;
}

// ── the frame ────────────────────────────────────────────────────────────────────────────────────────────────────
// The blade's frame at the heel: `bl` heel to toe, `bu` up the blade (the shaft's lean off the blade, so blade and
// shaft are one plane), `nf` out of the forehand face. Null when the points can't make a stick.
function frameOf(butt, heel, toe, hand) {
  for (const p of [butt, heel, toe]) if (!p || !Number.isFinite(p[0] + p[1] + p[2])) return null;
  let blx = toe[0] - heel[0], bly = toe[1] - heel[1], blz = toe[2] - heel[2];
  const L = Math.hypot(blx, bly, blz);
  let shx = butt[0] - heel[0], shy = butt[1] - heel[1], shz = butt[2] - heel[2];
  const Ls = Math.hypot(shx, shy, shz);
  if (!(L > 0.05) || !(Ls > 0.5)) return null;
  blx /= L; bly /= L; blz /= L; shx /= Ls; shy /= Ls; shz /= Ls;
  const cs = shx * blx + shy * bly + shz * blz;
  let ux = shx - blx * cs, uy = shy - bly * cs, uz = shz - blz * cs, ul = Math.hypot(ux, uy, uz);
  if (ul < 0.15) {
    // the shaft along the blade (a stick held up, the blade turned along it): the blade's up is the world's, off it
    ux = -blx * blz; uy = -bly * blz; uz = 1 - blz * blz; ul = Math.hypot(ux, uy, uz);
    if (ul < 0.2) { ux = 0; uy = blz; uz = -bly; ul = Math.hypot(ux, uy, uz); }
  }
  ux /= ul; uy /= ul; uz /= ul;
  const ct = shx * ux + shy * uy + shz * uz, sg = hand === 'R' ? -1 : 1;
  const nf = [(bly * uz - blz * uy) * sg, (blz * ux - blx * uz) * sg, (blx * uy - bly * ux) * sg];
  return { L, Ls, cs, ct, bl: [blx, bly, blz], bu: [ux, uy, uz], nf, sh: [shx, shy, shz] };
}

// The blade's outline in its own plane: s along the blade from the heel (feet), t up it. The heel rounds up and
// back into the hosel; the toe rounds into its tip at `tc`.
function shapeOf(F, cv) {
  const L = F.L, round = cv.toe === 'round';
  const sB = Math.max(-0.25, Math.min(-0.03, (F.cs / Math.max(F.ct, 0.3)) * cv.hH));
  return { L, sB, hH: cv.hH, hT: cv.hT, tb: cv.hH * 0.85, rT: round ? Math.min(0.2, L * 0.22) : 0.05, rB: round ? Math.min(0.12, L * 0.13) : 0.035, tc: (round ? 0.38 : 0.45) * cv.hT };
}
const smooth = (x) => x * x * (3 - 2 * x);
function bottomAt(S, s) {
  if (s < 0) { const x = s / S.sB; return S.tb * (1 - Math.sqrt(Math.max(0, 1 - x * x))); }
  const s0 = S.L - S.rB;
  if (s > s0) { const x = Math.min(1, (s - s0) / S.rB); return S.tc * (1 - Math.sqrt(Math.max(0, 1 - x * x))); }
  return 0;
}
function topAt(S, s) {
  if (s < 0) return S.hH;
  const base = S.hH + (S.hT - S.hH) * smooth(Math.min(1, s / S.L)), s0 = S.L - S.rT;
  if (s > s0) { const x = Math.min(1, (s - s0) / S.rT); return S.tc + (base - S.tc) * Math.sqrt(Math.max(0, 1 - x * x)); }
  return base;
}
// how far the blade's middle stands off the straight line, toward the forehand (negative: it bows away, cupped)
function centreN(cv, S, s, t) {
  if (s <= 0) return 0;
  const x = Math.min(1, s / S.L);
  return -cv.depth * Math.sin(Math.PI * Math.pow(x, cv.k)) - t * cv.open * smooth(x);
}
const thickAt = (S, s) => (s <= 0 ? BLADE_TH[0] : BLADE_TH[0] + (BLADE_TH[1] - BLADE_TH[0]) * Math.min(1, s / S.L));
// A point on the blade's surface: at s, round its section by phi (0 the bottom edge, pi/2 the middle of the
// forehand face, pi the top edge, 3pi/2 the backhand face), `lift` feet off it. Into `out` at `o`.
function bladeAt(heel, F, S, cv, s, phi, lift, taped, out, o) {
  const b = bottomAt(S, s), tp = topAt(S, s), cp = Math.cos(phi), sp = Math.sin(phi);
  const t = b + (tp - b) * (1 - cp) * 0.5, th = thickAt(S, s) + (taped ? 0.0012 : 0);
  const n = centreN(cv, S, s, t) + (sp >= 0 ? 1 : -1) * (th * Math.pow(Math.abs(sp), 0.35) + lift);
  for (let i = 0; i < 3; i++) out[o + i] = heel[i] + F.bl[i] * s + F.bu[i] * t + F.nf[i] * n;
}

// The blade's bottom edge in the world, heel to toe, and its frame: what the gate holds to the heel-to-toe line.
export function stickBlade(butt, heel, toe, look, det = 2) {
  const F = frameOf(butt, heel, toe, look.hand);
  if (!F) return null;
  const S = shapeOf(F, look.cv), cols = bladeCols(S, det, look.cover), pts = [], p = [0, 0, 0];
  for (const s of cols) { bladeAt(heel, F, S, look.cv, s, 0, 0, false, p, 0); pts.push([p[0], p[1], p[2]]); }
  return { pts, L: F.L, sB: S.sB, depth: look.cv.depth, bl: F.bl, bu: F.bu, nf: F.nf, hT: look.cv.hT };
}

// The blade's columns along s: round the heel, along the blade, and close round the toe, with the tape's ends.
function bladeCols(S, det, cover) {
  const out = [], nh = det > 1 ? 4 : det ? 2 : 1, nb = det > 1 ? 16 : det ? 8 : 3, nt = det > 1 ? 6 : det ? 3 : 2;
  const sT = S.L - Math.max(S.rT, S.rB);
  for (let i = 0; i < nh; i++) out.push(S.sB * Math.cos((i / nh) * Math.PI * 0.5));
  for (let i = 0; i < nb; i++) out.push((sT * i) / nb);
  for (let i = 0; i <= nt; i++) out.push(sT + (S.L - sT) * Math.sin((i / nt) * Math.PI * 0.5));
  if (det && cover) for (const c of [cover[0] * S.L, cover[1] * S.L]) {
    if (!(c > 0.004 && c < S.L - 0.004)) continue;
    let j = 0;
    while (j < out.length && out[j] < c) j++;
    if (j < out.length && out[j] - c < 0.006) out[j] = c;
    else if (j > 0 && c - out[j - 1] < 0.006) out[j - 1] = c;
    else out.splice(j, 0, c);
  }
  return out;
}

// ── writing triangles ────────────────────────────────────────────────────────────────────────────────────────────
function grow(b, more) {
  const need = (b.n + more) * STICK_STRIDE;
  if (need <= b.data.length) return;
  const d = new Float32Array(Math.max(need, b.data.length * 2));
  d.set(b.data.subarray(0, b.n * STICK_STRIDE)); b.data = d;
}
function vx(b, P, p, N, q, c, ink) {
  const o = b.n * STICK_STRIDE, d = b.data;
  d[o] = P[p]; d[o + 1] = P[p + 1]; d[o + 2] = P[p + 2]; d[o + 3] = N[q]; d[o + 4] = N[q + 1]; d[o + 5] = N[q + 2];
  d[o + 6] = c[0]; d[o + 7] = c[1]; d[o + 8] = c[2]; d[o + 9] = c[3]; d[o + 10] = 0; d[o + 11] = 0; d[o + 12] = ink;
  b.n++;
}
// a quad of four corners in `Q` (12 floats) with one normal
const _Q = new Float32Array(12), _QN = new Float32Array(3);
function flat(b, c, ink) {
  const ax = _Q[3] - _Q[0], ay = _Q[4] - _Q[1], az = _Q[5] - _Q[2], bx = _Q[9] - _Q[0], by = _Q[10] - _Q[1], bz = _Q[11] - _Q[2];
  let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
  const l = Math.hypot(nx, ny, nz) || 1; _QN[0] = nx / l; _QN[1] = ny / l; _QN[2] = nz / l;
  grow(b, 6);
  for (const k of [0, 3, 6, 0, 6, 9]) vx(b, _Q, k, _QN, 0, c, ink);
}

// A closed loft: `cols` rings of `M` points each in P (and their normals in N), quad by quad, coloured by `colOf(i, k)`.
function loftOut(b, P, N, cols, M, colOf, ink) {
  grow(b, (cols - 1) * M * 6);
  for (let i = 0; i < cols - 1; i++) for (let k = 0; k < M; k++) {
    const c = colOf(i, k);
    if (!c) continue;
    const k1 = (k + 1) % M, a = (i * M + k) * 3, bb = ((i + 1) * M + k) * 3, cc = ((i + 1) * M + k1) * 3, dd = (i * M + k1) * 3;
    vx(b, P, a, N, a, c, ink); vx(b, P, bb, N, bb, c, ink); vx(b, P, cc, N, cc, c, ink);
    vx(b, P, a, N, a, c, ink); vx(b, P, cc, N, cc, c, ink); vx(b, P, dd, N, dd, c, ink);
  }
}
let _P = new Float32Array(3 * 1024), _N = new Float32Array(3 * 1024);
function scratch(n) { if (_P.length < n * 3) { _P = new Float32Array(n * 6); _N = new Float32Array(n * 6); } }

// the shaft's section: a superellipse, tabulated per ring size (points and their normals' parts)
const _sec = new Map();
function section(M) {
  let t = _sec.get(M);
  if (t) return t;
  t = new Float32Array(M * 4);
  for (let k = 0; k < M; k++) {
    const a = ((k + 0.5) / M) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), e = 2 / SHAFT_P, f = (2 * (SHAFT_P - 1)) / SHAFT_P;
    t[k * 4] = Math.sign(c) * Math.abs(c) ** e; t[k * 4 + 1] = Math.sign(s) * Math.abs(s) ** e;
    t[k * 4 + 2] = Math.sign(c) * Math.abs(c) ** f; t[k * 4 + 3] = Math.sign(s) * Math.abs(s) ** f;
  }
  _sec.set(M, t);
  return t;
}

// ── the stick ────────────────────────────────────────────────────────────────────────────────────────────────────
// Builds the stick into `b` (an arena batch, or anything with `data` and `n`). `opt.r` is the shaft's radius where
// the hands go (gl/arena-mesh.js STICK_R), `opt.bend` a point the loaded shaft bows through (the rig's J.meta.bend),
// `opt.ink` whether the comic line is drawn round it. Returns the vertex ranges it wrote ({ from, blade: [a, b], to }),
// or null if the points can't make a stick.
export function buildStick(b, butt, heel, toe, look, det = 1, opt = {}) {
  const F = frameOf(butt, heel, toe, look.hand);
  if (!F) return null;
  const from = b.n, cv = look.cv, S = shapeOf(F, cv), ink = opt.ink ? 0 : -1, r = opt.r || 0.037;
  const aW = r * SHAFT_W, aT = r * SHAFT_T, Ls = F.Ls;

  // ── the shaft, butt to hosel, as stations down it: [q from the butt (feet), half-width, half-thickness, the
  // colour from here to the next, the wrap's slant]
  const st = [];
  const at = (q, w, t, c, tilt = 0) => { if (st.length && q < st[st.length - 5]) q = st[st.length - 5]; st.push(q, w, t, c, tilt); };
  const lamTop = cv.hH / Math.max(F.ct, 0.3), qEnd = Ls - lamTop * 0.25, qh0 = Math.min(qEnd - 0.1, Math.max(0.9, Ls - lamTop - HOSEL_L));
  const G = Math.min(look.grip, qh0 - 0.5), K = look.knob, Sh = look.shaft;
  if (!det) {
    at(0, aW * 1.25, aT * 1.25, K); at(0.1, aW * 1.1, aT * 1.1, K); at(G, aW * 1.07, aT * 1.07, K); at(G, aW, aT, Sh);
    if (look.band && G + 0.6 < qh0) { at(G + 0.12, aW, aT, look.band[1]); at(G + 0.36, aW, aT, Sh); }
    at(qh0, aW, aT, look.core); at(qEnd, HOSEL_W, HOSEL_T, look.core);
  } else {
    // the knob: tape built up at the butt, a cap of it over the end
    at(0, aW * 1.16, aT * 1.16, K); at(0.012, aW * 1.34, aT * 1.34, K); at(0.045, aW * 1.4, aT * 1.4, K); at(0.08, aW * 1.3, aT * 1.3, K); at(0.11, aW * 1.1, aT * 1.1, K);
    // the grip: a candy cane (tape with the shaft showing between its turns) or a smooth wrap, slanted as tape wound
    // round goes; close up its edges stand proud
    const proud = det > 1 ? 1.075 : 1.07;
    if (look.cane) {
      const tl = CANE_PITCH * 0.45, qt = CANE_PITCH * CANE_TAPE;
      for (let q = 0.11; q < G - CANE_PITCH * 0.5; q += CANE_PITCH) {
        // (near, a turn is a band of tape and a band of shaft; close up the tape's edges are steps)
        if (det > 1) { at(q, aW * proud, aT * proud, K, tl); at(q + qt, aW * proud, aT * proud, K, tl); at(q + qt, aW, aT, Sh, tl); at(q + CANE_PITCH, aW, aT, K, tl); }
        else { at(q, aW * proud, aT * proud, K, tl); at(q + qt, aW, aT, Sh, tl); }
      }
    } else if (det > 1) {
      for (let q = 0.11; q < G - 0.03; q += 0.07) { at(q, aW * 1.065, aT * 1.065, K, 0.03); at(q + 0.035, aW * 1.09, aT * 1.09, K, 0.03); }
    }
    at(G, aW * 1.07, aT * 1.07, K); at(G, aW, aT, Sh);
    // the club's band under the grip: trim, the jersey's colour, trim
    const qb = G + 0.12;
    if (look.band && qb + 0.5 < qh0) { at(qb, aW, aT, look.band[0]); at(qb + 0.025, aW, aT, look.band[1]); at(qb + 0.215, aW, aT, look.band[0]); at(qb + 0.24, aW, aT, Sh); }
    // the lower shaft's graphic: a stripe of the accent and a panel down to the hosel
    const qg = qh0 - 0.6;
    if (look.lower && qg > qb + 0.5) { at(qg, aW, aT, look.accent); at(qg + 0.04, aW, aT, Sh); at(qg + 0.09, aW, aT, look.panel); }
    // the hosel, narrowing into the blade's heel
    for (const u of [0, 0.4, 0.75, 1]) at(qh0 + (qEnd - qh0) * u, aW + (HOSEL_W - aW) * smooth(u), aT + (HOSEL_T - aT) * u ** 0.7, look.core);
  }
  const nS = st.length / 5, M = det > 1 ? 16 : det ? 8 : 4, sec = section(M);
  scratch(nS * M + 64);
  const P = _P, N = _N;
  // the shaft's line: straight from the butt to the heel, or bowed through `bend` (a quadratic through it at halfway)
  const B = opt.bend && Number.isFinite(opt.bend[0] + opt.bend[1] + opt.bend[2]) ? opt.bend : null;
  const Qc = B ? [0, 1, 2].map((i) => 2 * B[i] - 0.5 * (butt[i] + heel[i])) : null;
  const nf = F.nf;
  for (let j = 0; j < nS; j++) {
    const q = st[j * 5], w = st[j * 5 + 1], t = st[j * 5 + 2], tilt = st[j * 5 + 4], u = q / Ls;
    let cx, cy, cz, dx, dy, dz;
    if (Qc) {
      const a = (1 - u) * (1 - u), m = 2 * u * (1 - u), z = u * u;
      cx = a * butt[0] + m * Qc[0] + z * heel[0]; cy = a * butt[1] + m * Qc[1] + z * heel[1]; cz = a * butt[2] + m * Qc[2] + z * heel[2];
      dx = 2 * (1 - u) * (Qc[0] - butt[0]) + 2 * u * (heel[0] - Qc[0]); dy = 2 * (1 - u) * (Qc[1] - butt[1]) + 2 * u * (heel[1] - Qc[1]); dz = 2 * (1 - u) * (Qc[2] - butt[2]) + 2 * u * (heel[2] - Qc[2]);
      const dl = Math.hypot(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
    } else {
      dx = -F.sh[0]; dy = -F.sh[1]; dz = -F.sh[2];
      cx = butt[0] + dx * q; cy = butt[1] + dy * q; cz = butt[2] + dz * q;
    }
    // the section's axes: across the faces (nf off the shaft) and along them
    const nd = nf[0] * dx + nf[1] * dy + nf[2] * dz;
    let ax = nf[0] - dx * nd, ay = nf[1] - dy * nd, az = nf[2] - dz * nd;
    const al = Math.hypot(ax, ay, az) || 1; ax /= al; ay /= al; az /= al;
    const wx = dy * az - dz * ay, wy = dz * ax - dx * az, wz = dx * ay - dy * ax;
    for (let k = 0; k < M; k++) {
      const ce = sec[k * 4], se = sec[k * 4 + 1], sl = tilt * ce, o = (j * M + k) * 3;
      P[o] = cx + wx * ce * w + ax * se * t + dx * sl; P[o + 1] = cy + wy * ce * w + ay * se * t + dy * sl; P[o + 2] = cz + wz * ce * w + az * se * t + dz * sl;
      const nw = sec[k * 4 + 2] / w, nn = sec[k * 4 + 3] / t;
      let nx = wx * nw + ax * nn, ny = wy * nw + ay * nn, nz = wz * nw + az * nn;
      const l = Math.hypot(nx, ny, nz) || 1; N[o] = nx / l; N[o + 1] = ny / l; N[o + 2] = nz / l;
    }
  }
  loftOut(b, P, N, nS, M, (i) => (st[(i + 1) * 5] - st[i * 5] < 1e-5 && Math.abs(st[(i + 1) * 5 + 1] - st[i * 5 + 1]) < 1e-5 ? null : st[i * 5 + 3]), ink);
  if (det) {
    // the tape over the butt's end
    const o = nS * M * 3, cap = shade(K, -0.12);
    P[o] = butt[0] - F.sh[0] * -0.006; P[o + 1] = butt[1] - F.sh[1] * -0.006; P[o + 2] = butt[2] - F.sh[2] * -0.006;
    N[o] = F.sh[0]; N[o + 1] = F.sh[1]; N[o + 2] = F.sh[2];
    grow(b, M * 3);
    for (let k = 0; k < M; k++) { const k1 = (k + 1) % M; vx(b, P, o, N, o, cap, ink); vx(b, P, k * 3, N, o, cap, ink); vx(b, P, k1 * 3, N, o, cap, ink); }
  }
  // the wordmark, low on the shaft, on both wide faces
  if (det > 1 && look.word.length) {
    const q0 = Math.max(G + 0.5, qh0 - 1.55), q1 = qh0 - 0.75;
    if (q1 - q0 > 0.3) for (const [g0, g1] of look.word) for (const side of [1, -1]) {
      const qa = q0 + (q1 - q0) * g0, qb2 = q0 + (q1 - q0) * g1, ua = qa / Ls, ub = qb2 / Ls;
      const ca = [0, 1, 2].map((i) => butt[i] + (heel[i] - butt[i]) * ua), cb = [0, 1, 2].map((i) => butt[i] + (heel[i] - butt[i]) * ub);
      const d = [-F.sh[0], -F.sh[1], -F.sh[2]], nd = nf[0] * d[0] + nf[1] * d[1] + nf[2] * d[2];
      const ax = [0, 1, 2].map((i) => nf[i] - d[i] * nd), al = Math.hypot(...ax), A = ax.map((v) => (v / al) * side);
      const Wv = [d[1] * A[2] - d[2] * A[1], d[2] * A[0] - d[0] * A[2], d[0] * A[1] - d[1] * A[0]], off = aT + 0.0015, h = aW * 0.5;
      for (let i = 0; i < 3; i++) {
        _Q[i] = ca[i] + A[i] * off - Wv[i] * h; _Q[3 + i] = cb[i] + A[i] * off - Wv[i] * h;
        _Q[6 + i] = cb[i] + A[i] * off + Wv[i] * h; _Q[9 + i] = ca[i] + A[i] * off + Wv[i] * h;
      }
      flat(b, look.accent, -1);
    }
  }

  // ── the blade
  const bladeFrom = b.n, cols = bladeCols(S, det, look.cover), nC = cols.length, R = det > 1 ? 14 : det ? 8 : 4;
  const c0 = look.cover[0] * S.L, c1 = look.cover[1] * S.L, taped = (s) => det > 0 && s >= c0 - 1e-6 && s <= c1 + 1e-6;
  const tapedQuad = (i) => { const m = (cols[i] + cols[i + 1]) * 0.5; return m >= c0 && m <= c1; };
  scratch(nC * R + 64);
  const BP = _P, BN = _N;
  for (let i = 0; i < nC; i++) for (let k = 0; k < R; k++) bladeAt(heel, F, S, cv, cols[i], (k / R) * Math.PI * 2, 0, taped(cols[i]), BP, (i * R + k) * 3);
  // normals from the grid, turned out of the section
  for (let i = 0; i < nC; i++) {
    let mx = 0, my = 0, mz = 0;
    for (let k = 0; k < R; k++) { const o = (i * R + k) * 3; mx += BP[o]; my += BP[o + 1]; mz += BP[o + 2]; }
    mx /= R; my /= R; mz /= R;
    const ia = Math.max(0, i - 1), ib = Math.min(nC - 1, i + 1);
    for (let k = 0; k < R; k++) {
      const o = (i * R + k) * 3, ka = ((k + R - 1) % R), kb = (k + 1) % R;
      const sx = BP[(ib * R + k) * 3] - BP[(ia * R + k) * 3], sy = BP[(ib * R + k) * 3 + 1] - BP[(ia * R + k) * 3 + 1], sz = BP[(ib * R + k) * 3 + 2] - BP[(ia * R + k) * 3 + 2];
      const rx = BP[(i * R + kb) * 3] - BP[(i * R + ka) * 3], ry = BP[(i * R + kb) * 3 + 1] - BP[(i * R + ka) * 3 + 1], rz = BP[(i * R + kb) * 3 + 2] - BP[(i * R + ka) * 3 + 2];
      let nx = ry * sz - rz * sy, ny = rz * sx - rx * sz, nz = rx * sy - ry * sx, l = Math.hypot(nx, ny, nz);
      const ox = BP[o] - mx, oy = BP[o + 1] - my, oz = BP[o + 2] - mz;
      if (!(l > 1e-9)) { nx = ox; ny = oy; nz = oz; l = Math.hypot(nx, ny, nz) || 1; }
      if (nx * ox + ny * oy + nz * oz < 0) l = -l;
      BN[o] = nx / l; BN[o + 1] = ny / l; BN[o + 2] = nz / l;
    }
  }
  const tapeCol = look.tape, core = look.core, worn = blend(look.tape, look.wear, 0.45);
  loftOut(b, BP, BN, nC, R, (i, k) => (tapedQuad(i) ? (det > 1 && (k === 0 || k === R - 1) ? worn : tapeCol) : core), ink);
  // the heel's end, under the hosel
  {
    const o = nC * R * 3;
    let mx = 0, my = 0, mz = 0;
    for (let k = 0; k < R; k++) { mx += BP[k * 3]; my += BP[k * 3 + 1]; mz += BP[k * 3 + 2]; }
    BP[o] = mx / R; BP[o + 1] = my / R; BP[o + 2] = mz / R; BN[o] = -F.bl[0]; BN[o + 1] = -F.bl[1]; BN[o + 2] = -F.bl[2];
    grow(b, R * 3);
    for (let k = 0; k < R; k++) { const k1 = (k + 1) % R; vx(b, BP, o, BN, o, core, ink); vx(b, BP, k1 * 3, BN, o, core, ink); vx(b, BP, k * 3, BN, o, core, ink); }
  }
  if (det) {
    // the tape's seams: one turn every TAPE_PITCH, slanting up the forehand face and down the backhand
    const segs = det > 1 ? 4 : 2, hw = 0.0035, p = [0, 0, 0], q = [0, 0, 0];
    for (let s0 = c0; s0 < c1; s0 += TAPE_PITCH) for (const half of [0, 1]) {
      for (let j = 0; j < segs; j++) {
        const fa = 0.1 + (0.8 * j) / segs, fb = 0.1 + (0.8 * (j + 1)) / segs;
        const pa = (half + fa) * Math.PI, pb = (half + fb) * Math.PI, sa = s0 + TAPE_PITCH * (half + fa) * 0.5, sb = s0 + TAPE_PITCH * (half + fb) * 0.5;
        if (sa > c1 || sb > c1) continue;
        bladeAt(heel, F, S, cv, sa, pa, 0.0016, true, p, 0); bladeAt(heel, F, S, cv, sb, pb, 0.0016, true, q, 0);
        for (let i = 0; i < 3; i++) {
          _Q[i] = p[i] - F.bl[i] * hw; _Q[3 + i] = q[i] - F.bl[i] * hw; _Q[6 + i] = q[i] + F.bl[i] * hw; _Q[9 + i] = p[i] + F.bl[i] * hw;
        }
        flat(b, look.seam, -1);
      }
    }
    // close up, the puck's marks on white tape, on the forehand face
    if (det > 1) for (const [fs, fv, sz, ang] of look.marks) {
      const s = c0 + (c1 - c0) * fs;
      bladeAt(heel, F, S, cv, s, fv * Math.PI, 0.0024, true, p, 0);
      const ca = Math.cos(ang) * sz, sa = Math.sin(ang) * sz * 0.5;
      for (let i = 0; i < 3; i++) {
        const u = F.bl[i] * ca + F.bu[i] * sa, v = -F.bl[i] * sa * 0.6 + F.bu[i] * ca * 0.35;
        _Q[i] = p[i] - u - v; _Q[3 + i] = p[i] + u - v; _Q[6 + i] = p[i] + u + v; _Q[9 + i] = p[i] - u + v;
      }
      flat(b, MARK, -1);
    }
  }
  return { from, blade: [bladeFrom, b.n], to: b.n };
}
