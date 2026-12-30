// A SHIP'S HELM IN HER BRIDGE (docs/proposals/echelon-superyacht.md "The helm"), drawn from client/shared/helm-console.js.
//
//   shiphelm    the console: a middle and two wings under the windscreen, five displays, the telegraphs' drum, the
//               wheel's column, the keys and every word on them. Built once, with the room.
//   helmwing    the small one on a bridge wing: the middle part alone, with no wheel
//   helmchair   a pilot's chair on a pedestal
//
// What moves is helmBatch: the wheel, the three levers and the lamps, posed from the orders she's been given and hung on
// the room as `helmExtra` (panels/room-helm.js), built again only when one of them changes. The displays' pictures are
// decals (panels/helm-screens.js); here they're black glass in a steel frame.
//
// ⚠ NOTHING HERE HAS A NUMBER FOR WHERE A CONTROL IS. A click is looked for at the table's points, so a lever drawn from
// anything else would be one you can see and can't pull.
import { MAT, createBatch, vtx, lin } from './ballpark-mesh.js';
import { legend } from '../../../../shared/legend-font.js';
import { HELM, SCREEN, LEVER, BELLS, NOTCHES, KEY_H, consoleOf, isHelm, WHEEL, helmFace, onFace, onHelm, onWheel, mitre, screenQuad, bellAngle, leverAt, thrusterAt, helmAt } from '../../../../shared/helm-console.js';
import { ROOM_TEXTURES } from './room-mesh.js';

const { GLOSS, METAL, SATIN, MATTE, LEATHER, EMISSIVE } = MAT;
const RAD = Math.PI / 180;
const GRAPHITE = '#262b31', DARK = '#15181c', GLASS = '#06080b', STEEL = '#8d979f', TRIM = '#5b646c', HIDE = '#3b2a20', BRASS = '#b98d47', WORN = '#d9b272', INK = '#e6edf2', CREAM = '#efe6cf', RED = '#8e1f1c';
const WALNUT = { t: 'roomWood', c: '#6b5b50' };

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };

// THE PEN: faces given in the console's own frame ([a, y, c], helm-console.js), put into the room's mesh or into a live batch
function roomPen(K, p, light) {
  const at = (q) => { const [u, v, y] = helmAt(p, q); return [u, v, y]; };
  const nr = (n) => { const [du, dv, dy] = helmAt(p, n, true); return K.nrmOf(du, dy, dv); };
  // `tex` is a painted material ({ t, c }), laid on by `uv` in metres
  const face = (ps, n, hex, { k = 1, surf = SATIN, tex = null, uv = null, raw = false } = {}) => {
    const T = tex && ROOM_TEXTURES[tex.t], glow = k >= 1.25;
    K.quad(T ? K.TB(tex.t) : K.solid, ps.map(at), nr(n), K.C(T ? tex.c : hex, k), glow ? K.E : surf, T ? uv.map(([x, y]) => [x / T, y / T]) : null, glow || raw, true);
  };
  return { face, plate: (toPt, n) => ({ plate: (ps, c, emis, l = 0) => K.quad(K.solid, ps.map(([x, y]) => at(toPt(x, y, l))), nr(n), c, emis > 0.5 ? K.E : MATTE, null, true) }), C: K.C, light };
}
function livePen(b, L, p) {
  const at = (q) => L.world(...helmAt(p, q)), o = L.world(...helmAt(p, [0, 0, 0]));
  const nr = (n) => unit(sub(L.world(...helmAt(p, n)), o));
  const put = (ps, n, col, surf) => { const P = ps.map(at), N = nr(n); for (const i of [0, 1, 2, 0, 2, 3]) vtx(b, P[i], N, [0, 0], col, surf); };
  const C = (hex, k = 1) => lin(hex).map((c) => c * k);
  return {
    face: (ps, n, hex, { k = 1, surf = SATIN } = {}) => put(ps, n, C(hex, k), k >= 1.25 ? EMISSIVE : surf), C,
    plate: (toPt, n) => ({ plate: (ps, c, emis, l = 0) => put(ps.map(([x, y]) => toPt(x, y, l)), n, c, emis > 0.5 ? EMISSIVE : MATTE) }),
  };
}

// ── shapes, on either pen ──
// a bar from a to b, `n` sides, closed at both ends
function bar(pen, a, b, r, hex, o = {}) {
  const n = o.n || 8, t = unit(sub(b, a)), e1 = unit(cross(t, Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), e2 = cross(t, e1), r1 = o.r1 ?? r;
  const P = (q, i, rr) => { const g = i / n * Math.PI * 2; return add(add(q, e1, Math.cos(g) * rr), e2, Math.sin(g) * rr); };
  for (let i = 0; i < n; i++) {
    const g = (i + 0.5) / n * Math.PI * 2, nn = add(e1.map((x) => x * Math.cos(g)), e2, Math.sin(g));
    pen.face([P(a, i, r), P(a, i + 1, r), P(b, i + 1, r1), P(b, i, r1)], nn, hex, o);
    if (o.caps !== false) { pen.face([a, P(a, i, r), P(a, i + 1, r), a], t.map((x) => -x), hex, o); pen.face([b, P(b, i, r1), P(b, i + 1, r1), b], t, hex, o); }
  }
}
function ball(pen, c, r, hex, o = {}) {
  const A = 5, B = 8, P = (i, j) => { const h = Math.PI * i / A - Math.PI / 2, g = j / B * Math.PI * 2; return [Math.cos(h) * Math.cos(g), Math.sin(h), Math.cos(h) * Math.sin(g)]; };
  for (let i = 0; i < A; i++) for (let j = 0; j < B; j++) {
    const q = [P(i, j), P(i, j + 1), P(i + 1, j + 1), P(i + 1, j)];
    pen.face(q.map((x) => add(c, x, r)), unit(q.reduce((m, x) => add(m, x), [0, 0, 0])), hex, o);
  }
}
// a block standing on a face: `x`, `up` its middle, `w`, `h` its size, from `l0` to `l1` off it, its top's edges eased
function block(pen, F, x, up, w, h, l0, l1, hex, o = {}) {
  const e = o.ease ?? Math.min(0.004, (l1 - l0) / 2), q = (i, j, l, s = 0) => onFace(F, x + i * (w / 2 - s), up + j * (h / 2 - s), l);
  pen.face([q(-1, -1, l1, e), q(1, -1, l1, e), q(1, 1, l1, e), q(-1, 1, l1, e)], F.n, hex, o);
  for (const [a, b, n] of [[[-1, -1], [1, -1], F.u.map((c) => -c)], [[1, 1], [-1, 1], F.u], [[1, -1], [1, 1], F.r], [[-1, 1], [-1, -1], F.r.map((c) => -c)]]) {
    pen.face([q(...a, l0), q(...b, l0), q(...b, l1 - e), q(...a, l1 - e)], n, hex, { ...o, k: (o.k || 1) * 0.9 });
    pen.face([q(...a, l1 - e), q(...b, l1 - e), q(...b, l1, e), q(...a, l1, e)], unit(add(n, F.n)), hex, o);
  }
}
const flat = (pen, F, x0, x1, u0, u1, l, hex, o = {}) => pen.face([onFace(F, x0, u0, l), onFace(F, x1, u0, l), onFace(F, x1, u1, l), onFace(F, x0, u1, l)], F.n, hex, o);
// a word on a face
const say = (pen, F, text, x, up, h, hex = INK, { lift = 0.003, emis = 0 } = {}) => legend(pen.plate((a, b, l) => onFace(F, a, b, lift + l), F.n), text, x, up, h, pen.C(hex, emis ? 1.8 : 1), emis);

// ── the console ──
// The section, front to back, as runs of [depth, height] with what each is made of
const LIP = [[0.035, 0.866], [0.006, 0.868], [-0.012, 0.88], [-0.012, 0.892], [0.0, 0.902]];
const SECTION = [
  [[HELM.toe[0], 0], [HELM.toe[0], HELM.toe[1]], { hex: '#0b0d0f', surf: MATTE }],
  [[HELM.toe[0], HELM.toe[1]], [HELM.front, HELM.toe[1]], { hex: '#0b0d0f', surf: MATTE }],
  [[HELM.front, HELM.toe[1]], [HELM.front, 0.866], { hex: GRAPHITE, surf: SATIN }],
  ...LIP.slice(1).map((q, i) => [LIP[i], q, { hex: HIDE, surf: LEATHER }]),
  [LIP[LIP.length - 1], [0.04, 0.9045], { hex: HIDE, surf: LEATHER }],
  [[0.04, 0.9041], HELM.fold, { hex: GRAPHITE, surf: SATIN }],
  [HELM.fold, HELM.crest, { hex: DARK, surf: GLOSS }],
  [HELM.crest, [HELM.back, HELM.crest[1]], { hex: GRAPHITE, surf: SATIN }],
  [[HELM.back, HELM.crest[1]], [HELM.back, 0], { hex: DARK, surf: SATIN }],
];
// how far along its front edge a part runs, left and right, at this depth
const runsOf = (C) => (part, d) => (!C.wing ? [-C.half, C.half] : part === 0 ? [-HELM.half - mitre(d), HELM.half + mitre(d)] : part < 0 ? [-HELM.wing, mitre(d)] : [-mitre(d), HELM.wing]);

// a console of plain steel, for a working room (`steel` in CONSOLES): the same shape without the leather and the walnut
const CASED = { [GRAPHITE]: '#56616a', [HIDE]: '#2a3035' };
function console_(K, p) {
  const lit = K.L?.spec?.tone?.accent || '#5fd0ff', pen = roomPen(K, p, lit), C = consoleOf(p.form), runs = runsOf(C), shell = C.steel ? CASED[GRAPHITE] : GRAPHITE;
  for (const part of C.parts) {
    const away = sub(onHelm(part, 0, 1, 0), onHelm(part, 0, 0, 0));
    const strip = ([d0, y0], [d1, y1], hex, o = {}, lift = 0, s = null) => {
      const l = Math.hypot(d1 - d0, y1 - y0) || 1, n = add([0, (d1 - d0) / l, 0], away, -(y1 - y0) / l), [a0, b0] = s || runs(part, d0), [a1, b1] = s || runs(part, d1);
      const q = (x, d, y) => add(onHelm(part, x, d, y), n, lift);
      pen.face([q(a0, d0, y0), q(b0, d0, y0), q(b1, d1, y1), q(a1, d1, y1)], n, hex, { ...o, uv: o.tex ? [[a0, 0], [b0, 0], [b1, l], [a1, l]] : null });
    };
    for (const [a, b, m] of SECTION) strip(a, b, (C.steel && CASED[m.hex]) || m.hex, m);
    // walnut let into its front, a panel at a time, with the light line under the lip
    const [w0, w1] = runs(part, HELM.front), n = part === 0 ? 3 : 2, step = (w1 - w0) / n;
    for (let i = 0; i < n; i++) strip([HELM.front, 0.15], [HELM.front, 0.815], C.steel ? '#6b767d' : '#5a3a26', C.steel ? { surf: SATIN } : { tex: WALNUT, surf: SATIN }, 0.006, [w0 + i * step + 0.02, w0 + (i + 1) * step - 0.02]);
    strip([HELM.front, 0.838], [HELM.front, 0.846], lit, { k: 1.5 }, 0.004, [w0 + 0.02, w1 - 0.02]);
    // the ends of the wings, or of the one part there is
    for (const e of part ? [part] : C.wing ? [] : [-1, 1]) {
      const s = e * (part ? HELM.wing : C.half), r = helmFace(part, 'work').r.map((x) => x * e), E = (d, y) => onHelm(part, s, d, y);
      const [f0, f1] = HELM.fold, [c0, c1] = HELM.crest, y0 = HELM.toe[1];
      pen.face([E(HELM.front, y0), E(HELM.front, 0.9), E(f0, f1), E(f0, y0)], r, shell);
      pen.face([E(f0, y0), E(f0, f1), E(c0, c1), E(c0, y0)], r, shell);
      pen.face([E(c0, y0), E(c0, c1), E(HELM.back, c1), E(HELM.back, y0)], r, shell);
      pen.face([E(HELM.toe[0], 0), E(HELM.toe[0], y0), E(HELM.back, y0), E(HELM.back, 0)], r, '#0b0d0f', { surf: MATTE });
    }
    // a steel rail along the top, on posts
    const [a, b] = runs(part, 0.685), y = HELM.crest[1] + 0.035, R = (x, yy) => onHelm(part, x, 0.685, yy);
    bar(pen, R(a + (part > 0 ? 0 : 0.03), y), R(b - (part < 0 ? 0 : 0.03), y), 0.011, STEEL, { surf: METAL });
    for (let i = 0; i <= n; i++) { const x = a + 0.06 + (b - a - 0.12) * i / n; bar(pen, R(x, HELM.crest[1] - 0.002), R(x, y), 0.007, STEEL, { surf: METAL, n: 6 }); }
  }
  // the displays: black glass in a steel frame, its name under it
  for (const S of C.screens) {
    const F = helmFace(S.part, 'glass'), mid = F.len / 2, hw = SCREEN.w / 2, hh = SCREEN.h / 2, e = 0.009;
    flat(pen, F, S.x - hw, S.x + hw, mid - hh, mid + hh, 0.002, GLASS, { surf: GLOSS });
    for (const [x0, x1, u0, u1] of [[-hw - e, hw + e, hh, hh + e], [-hw - e, hw + e, -hh - e, -hh], [-hw - e, -hw, -hh, hh], [hw, hw + e, -hh, hh]]) flat(pen, F, S.x + x0, S.x + x1, mid + u0, mid + u1, 0.006, TRIM, { surf: METAL });
    say(pen, F, S.label, S.x, mid - hh - e - 0.0165, 0.0155);
  }
  const W = helmFace(0, 'work');
  // steel let into the worktop under what your hands are on
  for (const G of C.groups || []) { flat(pen, W, G.x - G.w / 2, G.x + G.w / 2, 0.035, 0.318, 0.0012, '#30363c', { surf: METAL }); say(pen, W, G.label, G.x, 0.268, 0.026); }
  if (C.thruster) levers(pen, W, C);
  if (C.wheel) wheelColumn(pen, W);
  // the keys' caps; their lamps are live
  for (const k of C.keys) {
    block(pen, W, k.x, k.up, k.w + 0.008, k.h + 0.008, 0, 0.003, '#0a0c0e', { surf: MATTE });
    block(pen, W, k.x, k.up, k.w, k.h, 0.003, KEY_H, k.red ? RED : '#3a4148', { surf: SATIN });
    say(pen, W, k.label, k.x, k.up - 0.008, k.w > 0.2 ? 0.028 : 0.0165, k.red ? '#fff2ea' : INK, { lift: KEY_H + 0.001 });
  }
}
function levers(pen, W, C) {
  const TX = C.telegraphs[0].at[0], HX = C.thruster.at[0];
  flat(pen, W, TX - 0.075, Math.min(C.half - 0.01, TX + 0.355), 0.012 + 0.03, 0.325, 0.0012, '#30363c', { surf: METAL });
  flat(pen, W, HX - (C.wheel ? 0.195 : 0.185), HX + (C.wheel ? 0.195 : 0.185), 0.042, 0.325, 0.0012, '#30363c', { surf: METAL });
  telegraph(pen, W, C.telegraphs);
  // the thruster: a gate it swings in, and which way it pushes her
  const T = C.thruster.at;
  block(pen, W, T[0], -T[2], 0.2, 0.05, 0, 0.016, DARK, { surf: SATIN });
  flat(pen, W, T[0] - 0.085, T[0] + 0.085, -T[2] - 0.009, -T[2] + 0.009, 0.0165, '#050607', { surf: MATTE });
  say(pen, W, C.thruster.label, T[0], 0.064, 0.0185);   // on your side of it: past the lever, the lever stands in front of it
  say(pen, W, 'PORT', T[0] - 0.135, 0.115, 0.017); say(pen, W, 'STBD', T[0] + 0.135, 0.115, 0.017);
}
function wheelColumn(pen, W) {
  // the wheel's column, and the pad in the middle of it, which doesn't turn
  const hub = WHEEL.at, back = add(hub, WHEEL.n, -0.06);
  bar(pen, [0, 0.9, -0.16], back, 0.042, GRAPHITE, { n: 12, r1: 0.034 }); bar(pen, back, add(hub, WHEEL.n, -0.012), 0.034, STEEL, { surf: METAL, n: 12 });
  bar(pen, add(hub, WHEEL.n, 0.012), add(hub, WHEEL.n, 0.02), 0.05, DARK, { n: 16 });
  const pad = (x, y, l) => add(add(add(hub, [1, 0, 0], x), WHEEL.up, y), WHEEL.n, 0.0205 + l);
  legend(pen.plate(pad, WHEEL.n), 'RUDDER', 0, 0, 0.0155, pen.C(INK), 0);
  say(pen, W, 'PORT', -0.215, 0.3, 0.017); say(pen, W, 'STBD', 0.215, 0.3, 0.017);
}

// THE TELEGRAPHS' DRUM, between the two levers: cream for ahead and red for astern, a bell to each notch, so a lever
// stands at the word for what it's asking for
function telegraph(pen, W, [P, S]) {
  const R = LEVER.drum, a0 = P.at[0] + 0.022, a1 = S.at[0] - 0.022, mid = (a0 + a1) / 2, step = LEVER.swing / NOTCHES;
  const at = (a, deg, r = R) => [a, P.at[1] + Math.cos(deg * RAD) * r, P.at[2] + Math.sin(deg * RAD) * r], out = (deg) => [0, Math.cos(deg * RAD), Math.sin(deg * RAD)];
  // where the drum goes into the worktop, fore and aft: past the last bell each way
  const top = bellAngle(NOTCHES) - step * 1.6, end = bellAngle(-NOTCHES) + step * 0.75;
  const arc = (b0, b1, hex, d0, d1, r = R, o = {}) => { const n = Math.max(1, Math.round((d1 - d0) / 5)); for (let i = 0; i < n; i++) { const g0 = d0 + (d1 - d0) * i / n, g1 = d0 + (d1 - d0) * (i + 1) / n; pen.face([at(b0, g1, r), at(b1, g1, r), at(b1, g0, r), at(b0, g0, r)], out((g0 + g1) / 2), hex, o); } };
  const stop = bellAngle(0);
  arc(a0 + 0.006, a1 - 0.006, CREAM, top + 4, stop - step / 2); arc(a0 + 0.006, a1 - 0.006, '#1d2126', stop - step / 2, stop + step / 2); arc(a0 + 0.006, a1 - 0.006, RED, stop + step / 2, end);
  // brass at both edges and over the far end, worn bright where the levers rub
  for (const [b0, b1] of [[a0, a0 + 0.007], [a1 - 0.007, a1]]) arc(b0, b1, WORN, top, end, R + 0.0025, { surf: METAL });
  arc(a0, a1, BRASS, -70, top + 4, R + 0.0025, { surf: METAL });
  for (const [a, s] of [[a0, -1], [a1, 1]]) for (let g = -70; g < end; g += 10) { const g1 = Math.min(end, g + 10); pen.face([at(a, g, 0.02), at(a, g1, 0.02), at(a, g1, R + 0.0025), at(a, g, R + 0.0025)], [s, 0, 0], BRASS, { surf: METAL }); }
  for (let n = -NOTCHES; n <= NOTCHES; n++) {
    const deg = bellAngle(n), g = deg * RAD, nn = out(deg), up = [0, Math.sin(g), -Math.cos(g)];
    const on = (x, y, l) => add(add([mid + x, P.at[1] + Math.cos(g) * R, P.at[2] + Math.sin(g) * R], up, y), nn, 0.0015 + l);
    legend(pen.plate(on, nn), BELLS[Math.abs(n)].label, 0, 0, 0.0165, pen.C(n > 0 ? '#1a1712' : '#fdf6e6'), 0);
    // a line between it and the next one ahead
    if (n < NOTCHES) { const d = deg - step / 2; pen.face([at(a0 + 0.007, d + 0.35, R + 0.001), at(a1 - 0.007, d + 0.35, R + 0.001), at(a1 - 0.007, d - 0.35, R + 0.001), at(a0 + 0.007, d - 0.35, R + 0.001)], out(d), n >= 0 ? '#8d8468' : '#d8a49a'); }
  }
  const x = P.at[0];
  // (clear of the starboard lever's knob, which stands out over the desk to the right of where it's hinged)
  say(pen, W, 'AHEAD', x + 0.3, 0.29, 0.0175); say(pen, W, 'ASTERN', x + 0.29, 0.064, 0.0175);
  say(pen, W, 'PORT', x - 0.041, 0.128, 0.0165); say(pen, W, 'STBD', x + 0.31, 0.128, 0.0165);
}

// ── what moves ──
/** The wheel, the levers and the lamps for `show`: { rud (degrees), port, stbd, thr (-1..1), lamps: { key id: colour } }. */
export function helmBatch(L, p, show) {
  const b = createBatch(4096), pen = livePen(b, L, p), W = helmFace(0, 'work'), C = consoleOf(p.form);
  if (C.wheel) wheelRim(pen, show);
  // the levers: brass, with a knob worn by a hand
  for (const t of C.telegraphs) {
    const v = show[t.id] || 0;
    bar(pen, leverAt(t, v, 0.25), leverAt(t, v, 0.94), 0.0085, BRASS, { surf: METAL, r1: 0.007, caps: false });
    ball(pen, leverAt(t, v), 0.023, WORN, { surf: METAL });
  }
  if (C.thruster) {
    const thr = (k) => thrusterAt(show.thr || 0, k, C.thruster);
    bar(pen, thr(0.1), thr(0.9), 0.008, STEEL, { surf: METAL, caps: false });
    ball(pen, thr(1), 0.02, '#1c2024', { surf: GLOSS });
  }
  // on a board of machines: how each one is, over its keys, and a line under the one you've picked
  for (const G of C.groups || []) {
    const c = show.state?.[G.m], x = G.x + G.w / 2 - 0.03;
    flat(pen, W, x - 0.016, x + 0.016, 0.265, 0.291, 0.004, c || '#15181b', c ? { k: 2 } : { surf: GLOSS });
    if (show.pick === G.m) flat(pen, W, G.x - G.w / 2 + 0.02, G.x + G.w / 2 - 0.02, 0.04, 0.0455, 0.004, '#6fd3f2', { k: 1.8 });
  }
  // a lamp along the top of each key
  for (const q of C.keys) {
    const c = show.lamps?.[q.id], w = q.w * 0.36, u = q.up + q.h / 2 - 0.013;
    flat(pen, W, q.x - w, q.x + w, u - 0.0035, u + 0.0035, KEY_H + 0.001, c || '#15181b', c ? { k: 2 } : { surf: GLOSS });
  }
  return b;
}
function wheelRim(pen, show) {
  // the wheel: a leather rim on three brass spokes, a gold band at its top so you can see how far over it is
  const turn = (show.rud || 0) * WHEEL.turn, N = 28, k = 0.0145, S = 7;
  const rim = (i, j) => { const g = turn + i / N * 360, h = j / S * Math.PI * 2, c = onWheel(g, WHEEL.r + Math.cos(h) * k, Math.sin(h) * k); return c; };
  for (let i = 0; i < N; i++) {
    const band = i === 0 || i === N - 1;
    for (let j = 0; j < S; j++) {
      const m = onWheel(turn + (i + 0.5) / N * 360, WHEEL.r), q = [rim(i, j), rim(i + 1, j), rim(i + 1, j + 1), rim(i, j + 1)];
      pen.face(q, unit(sub(q.reduce((s, x) => add(s, x, 0.25), [0, 0, 0]), m)), band ? '#e8c26a' : '#4a3324', { surf: band ? METAL : LEATHER });
    }
  }
  for (const g of [0, 120, 240]) bar(pen, onWheel(turn + g, 0.045), onWheel(turn + g, WHEEL.r - 0.008), 0.0085, BRASS, { surf: METAL, n: 6, r1: 0.0065, caps: false });
  for (let i = 0; i < 20; i++) { const g0 = i * 18, g1 = g0 + 18; pen.face([onWheel(g0, 0.034, 0.008), onWheel(g1, 0.034, 0.008), onWheel(g1, 0.052, 0.008), onWheel(g0, 0.052, 0.008)], WHEEL.n, BRASS, { surf: METAL }); }
}

/** The displays' corners in the world, for their pictures: [{ id, quad, n }] (gl/interiors.js decals). */
export function helmScreens(L, p) {
  const at = (q) => L.world(...helmAt(p, q)), o = L.world(...helmAt(p, [0, 0, 0]));
  return consoleOf(p.form).screens.map((S) => { const Q = screenQuad(S); return { id: S.id, quad: Q.quad.map(at), n: unit(sub(L.world(...helmAt(p, Q.n)), o)) }; });
}

// ── the chair ──
function chair(K, F, p) {
  const { P, pbox, alongX, alongY } = F, [u, v] = P(0, 0, 0), hide = p.hex || '#d9d2c4', pipe = '#2a2522';
  K.lathe(u, v, [[0.25, 0], [0.25, 0.018], [0.1, 0.05], [0.052, 0.07], [0.052, 0.42], [0.075, 0.45], [0, 0.45]], STEEL, 1, 20, METAL);
  // a ring to rest your feet on
  for (let i = 0; i < 12; i++) { const a = (g) => [Math.sin(g / 12 * 5.2 - 2.6) * 0.2, Math.cos(g / 12 * 5.2 - 2.6) * 0.2 + 0.09]; const q = a(i), r = a(i + 1); pbox(Math.min(q[0], r[0]) - 0.012, Math.max(q[0], r[0]) + 0.012, 0.235, 0.258, Math.min(q[1], r[1]) - 0.012, Math.max(q[1], r[1]) + 0.012, STEEL, 1, null, METAL); }
  pbox(-0.2, 0.2, 0.45, 0.49, -0.2, 0.2, DARK, 1, null, SATIN);
  K.rounded(...alongX(), -0.27, 0.27, -0.22, 0.27, 0.49, 0.62, 0.05, hide, 1, LEATHER);
  // the back: a bolster each side and a head, leaning a little
  const [to, dir] = alongX(-0.14, 0.6);
  K.rounded(to, dir, -0.2, 0.2, -0.27, -0.17, 0.6, 1.16, 0.045, hide, 1, LEATHER);
  for (const s of [-1, 1]) K.rounded(to, dir, s > 0 ? 0.19 : -0.27, s > 0 ? 0.27 : -0.19, -0.26, -0.13, 0.6, 1.08, 0.04, hide, 0.97, LEATHER);
  K.rounded(to, dir, -0.16, 0.16, -0.27, -0.18, 1.18, 1.34, 0.04, hide, 1, LEATHER);
  for (const y of [0.74, 0.88, 1.02]) { const a = to(-0.19, -0.168, y), c = to(0.19, -0.168, y), d = to(0.19, -0.168, y + 0.008), e = to(-0.19, -0.168, y + 0.008); K.quad(K.solid, [a, c, d, e], dir(0, 1, 0), K.C(pipe), LEATHER, null, false, true); }
  for (const s of [-1, 1]) { pbox(s * 0.3 - 0.022, s * 0.3 + 0.022, 0.5, 0.74, -0.14, -0.09, STEEL, 1, null, METAL); K.rounded(...F.alongZ(), -0.18, 0.16, s * 0.3 - 0.035, s * 0.3 + 0.035, 0.74, 0.785, 0.018, pipe, 1, LEATHER); }
  void alongY;
}

export function drawHelmForm(K, F, p) {
  if (isHelm(p.form)) { console_(K, p); return true; }
  if (p.form === 'helmchair') { chair(K, F, p); return true; }
  return false;
}
