// HAND-BUILT WORKS: what people who trust nothing they didn't make themselves put in a room. Cable on porcelain, lagged
// steam pipe with its gauges, carbon-filament bulbs on cloth flex, oil lamps on brackets, a speaking tube, a slate, a tool
// board, brass tags; and as furniture, a machine with its covers off and the bench its covers are off for. Pure: batches,
// no GL, on gl/room-kit.js.
//
// The room's content file places it (`flags.room.decor.works`), against its walls or, in a room cut in rock
// (client/shared/room-cave.js), against the rock wherever that stands:
//   lines   [{ kind: 'cable'|'knob'|'pipe', side, y, v0, v1, n?, r?, every?, valves?, gauges?, bare? }]
//             cable a bundle of `n` on iron hooks; knob a pair of bare copper wires on porcelain; pipe lagged canvas, bare
//             steel between each [v0, v1] of `bare`, with a wheel valve at each of `valves` and a dial at each of `gauges`
//   lamps   [{ kind: 'bulb', at: [u, v], y, k? } | { kind: 'oil', side, v, y, k? }]
//   boards  [{ side, v, y, w, h, title, lines }]    a slate in a timber frame, chalked
//   tubes   [{ side, v, text }]                     a brass speaking tube with its whistle in
//   tools   [{ side, v, y, w, h }]                  a tool board, each tool's outline painted, one of them gone
//   boxes   [{ side, v, y, text }]                  a junction box on the cable run
//   tags    [{ side, v, y, text, u? }]              an engraved brass plate; `u` how far from the middle it's fixed
//   frame   { step, iron?, skip? }                  in a room with four walls: pit props down the sides and a beam over each
//                                                   pair, none of them inside a [side, v0, v1] of `skip`
//   seams   { step }                                a bead of solder down every joint of a room lined in sheet
//   shafts  [{ at: [u, v], r, up }]                 a ring of plate let into the roof, and the shaft above it with its light
//
// ⚠ EVERY LAMP CALLS K.fit, or it lights nothing in a room with a mood, and is cold with the room's lights off.
import { caveClear, caveWall, caveAt } from '../../../../shared/room-cave.js';
import { MAT } from './ballpark-mesh.js';
import { legendWidth } from '../../../../shared/legend-font.js';
import { kitOf } from './room-yacht.js';
import { rockKit } from './room-cave.js';
import { glassLathe } from './lab-mesh.js';
import { IRON, STEEL, BRASS, COPPER, CHINA, RUBBER, CANVAS, SLATE, CHALK, RED, WARM, FLAME, hash, dial, plateOf } from './works-kit.js';
import { WIRELESS_FORMS } from './room-wireless.js';
import { STEAM_FORMS } from './room-steam.js';
import { QUARTERS_FORMS } from './room-quarters.js';
import { WRAITH_FORMS } from './room-wraith.js';

const { METAL, SATIN, MATTE, GLOSS, CLOTH } = MAT, GLOW = 40, TAU = Math.PI * 2;

// a frame on the wall at (side, v), out `off` metres from the rock's innermost point over `span` metres and heights `ys`
function onWall(K, L, side, v, span, ys, off = 0.03, u = null) {
  const s = side === 'left' ? -1 : 1, C = L.spec.cave, at = u ?? (C ? caveClear(C, side, v - span / 2, v + span / 2, ys) : L.w / 2) - off;
  const F = K.frame(s * at, v, -s, 0);
  return { F, s, u: s * at, c: (p) => kitOf(K, F, p) };
}
const rockAt = (L, side, v, y) => (L.spec.cave ? caveWall(L.spec.cave, side, v, y) : (side === 'left' ? -1 : 1) * L.w / 2);

/** Everything in `decor.works`. */
export function drawWorks(K, L, dc, { D, H, lamps, lampOn }) {
  const W = dc.works; if (!W || typeof W !== 'object') return;
  const R = rockKit(K), list = (q) => (Array.isArray(q) ? q.filter((x) => x && typeof x === 'object') : []);
  for (const q of list(W.lines)) (q.kind === 'pipe' ? pipe : q.kind === 'knob' ? knobs : cable)(K, L, R, { v0: 0, v1: D, ...q });
  let live = 0;
  for (const q of list(W.lamps)) {
    const at = q.kind === 'oil' ? oil(K, L, R, q, true) : bulb(K, L, R, q, H, lampOn);
    const l = { k: (Number(q.k) || 1) * (q.kind === 'oil' ? 0.62 : 0.8), r: 0.95, shape: 'globe', tint: q.kind === 'oil' ? FLAME : WARM };
    // (a few of them light people too: the renderer has six live lamps, and the rest are baked)
    if (lampOn && live < 4 && lamps.length < 6) { lamps.push({ p: L.world(...at), annex: false, ...l }); live++; } else K.fit?.(...at, l);
  }
  if (W.frame) frame(K, L, W.frame, D, H);
  if (W.seams) seams(K, L, W.seams, D, H);
  for (const q of list(W.shafts)) shaft(K, L, q, H, lampOn);
  for (const q of list(W.boards)) slate(K, L, R, q);
  for (const q of list(W.tubes)) speaker(K, L, R, q);
  for (const q of list(W.tools)) toolBoard(K, L, R, q);
  for (const q of list(W.boxes)) junction(K, L, R, q);
  for (const q of list(W.tags)) tag(K, L, q);
}

// ── what holds a room up ──
function frame(K, L, q, D, H) {
  const hu = L.w / 2, n = Math.max(1, Math.round(D / (Number(q.step) || 1.6))), skip = Array.isArray(q.skip) ? q.skip : [], O = { t: 'roomWood', c: q.iron ? '#5b6063' : '#7a6146' }, tex = q.iron ? { t: 'roomHandPlate', c: '#74797c' } : O, S = q.iron ? METAL : MATTE, w = q.iron ? 0.06 : 0.1;
  for (let i = 0; i <= n; i++) {
    const v = Math.min(D - w, Math.max(w, i * D / n)), free = (s) => !skip.some(([a, v0, v1]) => a === s && v > v0 - w && v < v1 + w), k = 0.86 + 0.2 * hash(i, 3);
    K.box(-hu, hu, v - w, v + w, H - 0.2, H - 0.02, '#ffffff', k, tex, S);
    for (const [s, e] of [['left', -1], ['right', 1]]) {
      if (!free(s)) continue;
      const a = e * hu, b = e * (hu - 0.15); K.box(Math.min(a, b), Math.max(a, b), v - w * 0.9, v + w * 0.9, 0, H - 0.2, '#ffffff', k * 0.95, tex, S);
      // a corner piece spiked across the joint, and the wedge that was knocked in when it settled
      const R = rockKit(K); R.rod([e * (hu - 0.1), v, H - 0.62], [e * (hu - 0.56), v, H - 0.2], q.iron ? 0.022 : 0.045, q.iron ? '#6b7073' : '#6a5238', k, S, 6); if (!q.iron) K.box(Math.min(a, e * (hu - 0.2)), Math.max(a, e * (hu - 0.2)), v - 0.06, v + 0.03, H - 0.235, H - 0.2, '#9a7c54', 1, null, MATTE);
    }
  }
}
// sheet, and the solder that joins it: a grid of beads on the walls and the ceiling, and a nail head at every crossing
function seams(K, L, q, D, H) {
  const hu = L.w / 2, st = Number(q.step) || 0.9, b = 0.011, hex = '#c9c4b4', R = rockKit(K), nu = Math.round(L.w / st), nv = Math.round(D / st), ny = Math.round(H / st);
  // a wall: `len` along it from `from`, `at(a, c, y0, y1)` the bead. Nothing crosses a doorway: a bead stops at its side or stands on its head
  const wall = (name, from, len, n, at, nail) => {
    const ways = (L.spec?.openings || []).filter((o) => (o.wall || 'front') === name).map((o) => [o.a - 0.06, o.b + 0.06, (o.y0 ? 9 : o.h || 2.1) + 0.06]);
    for (let i = 1; i < n; i++) { const x = from + i * len / n, d = ways.find((w) => x > w[0] - b && x < w[1] + b), y = d ? d[2] : 0.02; if (y < H - 0.1) at(x - b, x + b, y, H - 0.02); }
    for (let j = 1; j < ny; j++) {
      const y = j * H / ny; let runs = [[from, from + len]];
      for (const w of ways) if (y < w[2]) runs = runs.flatMap(([p, r]) => [[p, Math.min(r, w[0])], [Math.max(p, w[1]), r]]).filter(([p, r]) => r - p > 0.03);
      for (const [p, r] of runs) at(p, r, y - b, y + b);
      for (let i = 0; i < n; i++) { const x = from + i * len / n + 0.03; if (runs.some(([p, r]) => x > p && x < r)) nail?.(x, y); }
    }
  };
  for (const [name, e] of [['left', -1], ['right', 1]]) { const x = e * (hu - 0.004); wall(name, 0, D, nv, (v0, v1, y0, y1) => K.box(Math.min(x, x - e * b), Math.max(x, x - e * b), v0, v1, y0, y1, hex, 0.9, null, METAL), (v, y) => R.stud([x - e * b, v, y], [-e, 0, 0], 0.016, hex, 1.05)); }
  for (const [name, v, s] of [['front', 0.004, 1], ['back', D - 0.004, -1]]) wall(name, -hu, L.w, nu, (u0, u1, y0, y1) => K.box(u0, u1, Math.min(v, v + s * b), Math.max(v, v + s * b), y0, y1, hex, 0.9, null, METAL));
  for (let i = 1; i < nu; i++) K.box(-hu + i * L.w / nu - b, -hu + i * L.w / nu + b, 0, D, H - 0.004 - b, H - 0.004, hex, 0.85, null, METAL); for (let i = 1; i < nv; i++) K.box(-hu, hu, i * D / nv - b, i * D / nv + b, H - 0.004 - b, H - 0.004, hex, 0.85, null, METAL);
}
// a lift's shaft where it comes through the roof: the collar, four rails coming out of it, and the light up inside
function shaft(K, L, q, H, on) {
  const [u, v] = q.at, r = Number(q.r) || 3, C = L.spec.cave, roof = C ? caveAt(C, v).crown : H, y0 = roof - (Number(q.drop) || 1.5), lid = y0 + 0.55, R = rockKit(K), n = 32, P = (g, rr, y) => [u + Math.cos(g) * rr, v + Math.sin(g) * rr, y], nr = (x, y, z) => K.nrmOf(x, y, z);
  for (let i = 0; i < n; i++) {
    const g = i / n * TAU, h = (i + 1) / n * TAU, m = (g + h) / 2, cx = Math.cos(m), sz = Math.sin(m), tone = i % 4 ? 0.95 : 1.12, T = { t: 'roomHandPlate', c: '#6d7275' }, uv = (y) => [[g * r / 1.6, y / 1.6], [h * r / 1.6, y / 1.6], [h * r / 1.6, y0 / 1.6], [g * r / 1.6, y0 / 1.6]];
    K.quad(K.TB(T.t), [P(g, r + 0.12, roof + 0.4), P(h, r + 0.12, roof + 0.4), P(h, r + 0.12, y0), P(g, r + 0.12, y0)], nr(cx, 0, sz), K.C(T.c, tone), METAL, uv(roof), false, true);
    K.quad(K.TB(T.t), [P(g, r, roof + 0.4), P(h, r, roof + 0.4), P(h, r, y0), P(g, r, y0)], nr(-cx, 0, -sz), K.C(T.c, tone * 0.8), METAL, uv(roof), false, true);
    K.quad(K.solid, [P(g, r, y0), P(h, r, y0), P(h, r + 0.12, y0), P(g, r + 0.12, y0)], [0, -1, 0], K.C(i % 2 ? '#c9a13a' : '#1c1c1c', 1), SATIN, null, false, true);
    K.quad(K.solid, [P(g, 0.02, lid), P(h, 0.02, lid), P(h, r, lid), P(g, r, lid)], [0, -1, 0], K.C('#0d0e10', 1), MATTE, null, false, true);
    if (i % 4 === 0) { R.stud([...P(g, r + 0.12, y0 + 0.14)], nr(Math.cos(g), 0, Math.sin(g)), 0.03, '#8b8f92', 1.1); }
    if (on && i % 4 === 2) { K.box(u + cx * (r - 0.1) - 0.05, u + cx * (r - 0.1) + 0.05, v + sz * (r - 0.1) - 0.05, v + sz * (r - 0.1) + 0.05, y0 + 0.3, y0 + 0.36, '#ffd9a0', 2.2, null, GLOW); if (i % 8 === 2) K.fit?.(u + cx * (r - 0.35), v + sz * (r - 0.35), y0 + 0.05, { k: 0.8, r: 1.2, shape: 'globe', tint: WARM }); }
  }
  // the two halves of its lid, shut: a bright line across where they meet
  K.box(u - r, u + r, v - 0.012, v + 0.012, lid - 0.02, lid - 0.005, '#4a4e52', 1.2, null, METAL);
  for (let i = 0; i < 4; i++) { const g = Math.PI / 4 + i * Math.PI / 2, [a, b] = P(g, r - 0.12, 0); K.box(a - 0.06, a + 0.06, b - 0.06, b + 0.06, y0 - 0.5, roof, '#5b6063', 1, null, METAL); }
}

// ── what runs along a wall ──
// where a line is held: every `every` metres, `off` in from the innermost rock near it
function stations(L, q, off, step) {
  const n = Math.max(1, Math.round((q.v1 - q.v0) / step)), s = q.side === 'left' ? -1 : 1, C = L.spec.cave;
  return Array.from({ length: n + 1 }, (_, i) => { const v = q.v0 + (q.v1 - q.v0) * i / n; return [s * ((C ? caveClear(C, q.side, Math.max(0, v - step * 0.45), Math.min(L.d, v + step * 0.45), [q.y - 0.12, q.y, q.y + 0.12]) : L.w / 2) - off), v, q.y]; });
}
const SHEATH = [[RUBBER, 0.021], ['#5c2a22', 0.013], ['#6d7072', 0.017], [RUBBER, 0.015], ['#7a6b4a', 0.012], ['#2d3a35', 0.018], [RUBBER, 0.012]];
function cable(K, L, R, q) {
  const n = Math.max(1, Math.min(7, q.n || 5)), st = stations(L, q, 0.1, q.every || 1.3), s = q.side === 'left' ? -1 : 1;
  for (const [i, [u, v, y]] of st.entries()) {
    if (v < 0.05 || v > L.d - 0.05) continue;
    // the bracket: a flat of iron let into the rock, turned up at the end, with a strut under it
    const w = rockAt(L, q.side, v, y), far = Math.abs(w) + 0.06;
    K.box(Math.min(u - s * 0.045, s * far), Math.max(u - s * 0.045, s * far), v - 0.017, v + 0.017, y - 0.012, y - 0.004, IRON, 1.1, null, METAL);
    K.box(Math.min(u - s * 0.045, u - s * 0.037), Math.max(u - s * 0.045, u - s * 0.037), v - 0.017, v + 0.017, y - 0.012, y + 0.1, IRON, 1.2, null, METAL);
    R.rod([u, v, y - 0.012], [s * far, v, y - 0.17 - Math.min(0.2, Math.abs(far - Math.abs(u)) * 0.5)], 0.008, IRON, 1);
    if (i % 3 === 1) K.box(Math.min(u - s * 0.05, u + s * 0.05), Math.max(u - s * 0.05, u + s * 0.05), v + 0.05, v + 0.075, y + 0.002, y + 0.055, '#8a7a4a', 0.9, null, CLOTH);   // a tie of rag
  }
  for (let k = 0; k < n; k++) {
    const [hex, r] = SHEATH[k % SHEATH.length], lift = 0.012 + 0.03 * Math.floor(k / 2), over = s * ((k % 2 ? 0.024 : -0.014) + 0.008 * hash(k, 3)), pts = [];
    for (let i = 0; i + 1 < st.length; i++) {
      const a = st[i], b = st[i + 1], sag = 0.04 + 0.075 * hash(i * 1.3, k), m = 6;
      for (let j = 0; j < m; j++) { const t = j / m; pts.push([a[0] + (b[0] - a[0]) * t + over, a[1] + (b[1] - a[1]) * t, a[2] + lift - sag * 4 * t * (1 - t)]); }
    }
    const e = st[st.length - 1]; pts.push([e[0] + over, e[1], e[2] + lift]);
    R.tube(pts, r, hex, 1, SATIN, 6);
  }
}
// bare copper on porcelain, two wires a hand apart
function knobs(K, L, R, q) {
  const st = stations(L, q, 0.12, q.every || 1.7), s = q.side === 'left' ? -1 : 1;
  for (const h of [0, 0.16]) {
    for (const [u, v, y] of st) {
      if (v < 0.05 || v > L.d - 0.05) continue;
      const w = Math.abs(rockAt(L, q.side, v, y + h)) + 0.05;
      R.rod([u + s * 0.03, v, y + h], [s * w, v, y + h], 0.007, IRON, 1.1);
      for (const [d, r] of [[0.028, 0.028], [0.002, 0.021], [-0.024, 0.028]]) R.collar([u + s * d - s * 0.009, v, y + h], [s, 0, 0], 0.02, r, CHINA, 1, GLOSS, 12);
    }
    const pts = st.flatMap((a, i) => { const b = st[i + 1]; if (!b) return [[a[0], a[1], a[2] + h]]; return [0, 0.25, 0.5, 0.75].map((t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + h - 0.11 * t * (1 - t)]); });
    R.tube(pts, 0.0045, COPPER, 1.35, METAL, 5);
  }
}
function pipe(K, L, R, q) {
  const r = q.r || 0.055, st = stations(L, q, r + 0.1, 2.1), s = q.side === 'left' ? -1 : 1, bare = q.bare || [], isBare = (v) => bare.some(([a, b]) => v > a && v < b);
  const at = (v) => { let i = 0; while (i < st.length - 2 && st[i + 1][1] < v) i++; const a = st[i], b = st[i + 1], t = (v - a[1]) / (b[1] - a[1]); return [a[0] + (b[0] - a[0]) * t, v, a[2]]; };
  const cuts = [...new Set([...st.map((p) => p[1]), ...bare.flat()].map((v) => +v.toFixed(3)))].filter((v) => v >= q.v0 && v <= q.v1).sort((a, b) => a - b);
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = at(cuts[i]), b = at(cuts[i + 1]), wrap = !isBare((cuts[i] + cuts[i + 1]) / 2), len = cuts[i + 1] - cuts[i], pt = (t) => [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t);
    R.rod(a, b, r, '#6c5a4c', 1, METAL, 12);
    if (!wrap) continue;
    const e = 0.09 / len; if (e > 0.4) continue;
    const g = r + 0.032, A = pt(e), B = pt(1 - e), d = [0, 1, 2].map((k) => B[k] - A[k]);
    R.rod(A, B, g, CANVAS, 0.92, CLOTH, 12); R.disc(A, d.map((x) => -x), g, CANVAS, 0.75, CLOTH, 12); R.disc(B, d, g, CANVAS, 0.75, CLOTH, 12);
    const n = Math.max(1, Math.round(len * (1 - 2 * e) / 0.42));
    for (let k = 0; k <= n; k++) { const p = pt(e + 0.03 + (1 - 2 * e - 0.06) * k / n); R.collar(p, d, 0.022, g + 0.004, '#6f7274', 1.1, METAL, 12); }
  }
  for (const [u, v, y] of st) {
    // a flange pair at each hanger, and the hanger back to the rock
    if (v > q.v0 + 0.05 && v < q.v1 - 0.05) for (const k of [-0.022, 0.004]) { R.collar([u, v + k, y], [0, 1, 0], 0.018, r + 0.04, '#5a5552', 1.15, METAL, 12); for (let g = 0; g < 6; g++) R.collar([u + Math.cos(g / 6 * TAU) * (r + 0.022), v + k + (k < 0 ? -0.012 : 0.018), y + Math.sin(g / 6 * TAU) * (r + 0.022)], [0, 1, 0], 0.012, 0.009, STEEL, 1, METAL, 6); }
    const w = Math.abs(rockAt(L, q.side, Math.min(L.d - 0.05, Math.max(0.05, v + 0.2)), y)) + 0.06, vv = Math.min(L.d - 0.06, Math.max(0.06, v + 0.2));
    K.box(Math.min(u, s * w), Math.max(u, s * w), vv - 0.02, vv + 0.02, y - r - 0.055, y - r - 0.034, IRON, 1.1, null, METAL);
    R.rod([u - s * (r + 0.036), vv, y - r - 0.04], [u - s * (r + 0.036), vv, y + r * 0.6], 0.007, IRON, 1.2);
  }
  for (const v of q.valves || []) {
    // a globe valve: its body, its bonnet, a yoke and a cast wheel painted red
    const [u, , y] = at(v), out = u - s * (r + 0.19);
    R.collar([u, v - 0.09, y], [0, 1, 0], 0.18, r + 0.026, '#4c4a48', 1.2, METAL, 12);
    for (const k of [-0.11, 0.09]) R.collar([u, v + k, y], [0, 1, 0], 0.02, r + 0.045, '#4c4a48', 1.35, METAL, 12);
    R.collar([u - s * r, v, y], [-s, 0, 0], 0.07, 0.042, '#4c4a48', 1.3, METAL, 10); R.rod([u - s * (r + 0.07), v, y], [out, v, y], 0.011, STEEL, 1.1);
    const g = (a, rr) => [out, v + Math.cos(a) * rr, y + Math.sin(a) * rr], n = 14;
    R.tube(Array.from({ length: n + 1 }, (_, i) => g(i / n * TAU, 0.095)), 0.0105, RED, 1.1, SATIN, 6);
    for (let i = 0; i < 5; i++) R.rod(g(0, 0), g(i / 5 * TAU + 0.3, 0.093), 0.0075, RED, 1, SATIN, 5);
    R.collar([out + s * 0.012, v, y], [-s, 0, 0], 0.028, 0.02, RED, 1.2, SATIN, 8);
  }
  for (const [i, g] of (q.gauges || []).entries()) {
    const v = Array.isArray(g) ? g[0] : g, k = Array.isArray(g) ? g[1] : 0.35 + 0.4 * hash(i, 9), [u, , y] = at(v), F = K.frame(u - s * 0.02, v, -s, 0), c = kitOf(K, F, { w: 0.2, d: 0.1, h: 0.2 });
    R.tube([[u, v, y + r], [u, v, y + r + 0.05], [u - s * 0.02, v, y + r + 0.07]], 0.011, BRASS, 1); dial(K, R, c, 0, y + r + 0.15, 0, 0.082, k);
  }
}
// ── light ──
// a hand-blown bulb with a carbon filament, on cloth flex from a hook in the roof, in a cage of wire. Returns where its light is
function bulb(K, L, R, q, H, on) {
  const [u, v] = q.at, C = L.spec.cave, y = Number(q.y) || 2.3, top = C ? caveAt(C, v).crown - 0.02 : H, F = K.frame(u, v, 0, 1), c = kitOf(K, F, { w: 0.2, d: 0.2, h: 0.3 });
  R.tube([[u, v, top], [u + 0.012, v, (top + y) / 2 + 0.1], [u, v, y + 0.16]], 0.0055, '#5a3a28', 1, CLOTH, 5);
  K.lathe(u, v, [[0, top - 0.03], [0.03, top - 0.03], [0.036, top - 0.01], [0.03, top]], CHINA, 1, 12, GLOSS);
  K.lathe(u, v, [[0.026, y + 0.075], [0.03, y + 0.082], [0.03, y + 0.125], [0.016, y + 0.15], [0.008, y + 0.17], [0, y + 0.17]], BRASS, 1.05, 14, METAL);
  // (its glass has gone the colour of tea, as they do; lit, the filament's all you see of it)
  if (!on) glassLathe(c, 0, 0, [[0, y - 0.085], [0.028, y - 0.078], [0.05, y - 0.045], [0.056, y - 0.01], [0.046, y + 0.035], [0.026, y + 0.075]], 14, '#8a6a44');
  // the filament: two loops of carbon, amber, and dull when it's off
  const fil = (o, w) => Array.from({ length: 13 }, (_, i) => { const t = i / 12 * TAU; return [u + Math.sin(t) * 0.02 * Math.cos(w), v + Math.sin(t) * 0.02 * Math.sin(w), y - 0.005 + o - Math.cos(t) * 0.042]; });
  for (const w of [0.4, 1.9]) R.tube(fil(0, w), on ? 0.0032 : 0.0014, on ? '#ffb24e' : '#2b2320', on ? 2.6 : 1, METAL, 4, on);
  const ring = (r, z) => Array.from({ length: 11 }, (_, i) => [u + Math.cos(i / 10 * TAU) * r, v + Math.sin(i / 10 * TAU) * r, z]);
  R.tube(ring(0.084, y - 0.02), 0.0022, IRON, 1.3, METAL, 4); R.tube(ring(0.034, y + 0.095), 0.003, IRON, 1.3, METAL, 4);
  for (let i = 0; i < 6; i++) { const a = i / 6 * TAU, p = (r, z) => [u + Math.cos(a) * r, v + Math.sin(a) * r, z]; R.tube([p(0.033, y + 0.095), p(0.07, y + 0.06), p(0.084, y - 0.02), p(0.06, y - 0.085), p(0, y - 0.115)], 0.0022, IRON, 1.3, METAL, 4); }
  return [u, v, y - 0.01];
}
// an oil lamp on an iron bracket, with a tin reflector somebody polishes
function oil(K, L, R, q, on) {
  const s = q.side === 'left' ? -1 : 1, y = Number(q.y) || 1.7, w = Math.abs(rockAt(L, q.side, q.v, y)), u = s * (w - 0.2), v = q.v;
  R.tube([[s * (w + 0.06), v, y - 0.05], [u, v, y - 0.05], [u, v, y - 0.02]], 0.01, IRON, 1.1); R.tube([[s * (w + 0.06), v, y - 0.24], [u + s * 0.06, v, y - 0.05]], 0.008, IRON, 1);
  K.lathe(u, v, [[0, y - 0.022], [0.062, y - 0.022], [0.066, y - 0.012], [0.05, y - 0.006], [0.06, y + 0.02], [0.062, y + 0.045], [0.04, y + 0.07], [0.022, y + 0.078], [0.022, y + 0.095], [0.032, y + 0.1], [0.03, y + 0.112], [0, y + 0.112]], BRASS, 1.05, 18, METAL);
  const F = K.frame(u, v, -s, 0), c = kitOf(K, F, { w: 0.2, d: 0.2, h: 0.3 });
  c.glass(0, 0, [[0.027, y + 0.112], [0.036, y + 0.15], [0.034, y + 0.18], [0.021, y + 0.23], [0.018, y + 0.33]], 14);
  if (on) K.lathe(u, v, [[0.004, y + 0.115], [0.012, y + 0.135], [0.009, y + 0.16], [0, y + 0.192]], '#ffb454', 2.6, 10, GLOW);
  // the reflector, dished, behind it
  const at = (g, r, z) => c.P(Math.cos(g) * r, y + 0.16 + Math.sin(g) * r, z);
  for (let i = 0; i < 16; i++) { const g = i / 16 * TAU, h = (i + 1) / 16 * TAU, m = (g + h) / 2; for (const [r0, r1, z0, z1] of [[0, 0.075, -0.085, -0.078], [0.075, 0.115, -0.078, -0.055]]) K.quad(K.solid, [at(g, r0, z0), at(h, r0, z0), at(h, r1, z1), at(g, r1, z1)], c.N(-Math.cos(m) * 0.4, -Math.sin(m) * 0.4, 0.85), K.C('#c9c4b2', 1.05), METAL, null, false, true); }
  return [u - s * 0.05, v, y + 0.16];
}

// ── what's fixed to a wall ──
function slate(K, L, R, q) {
  const w = q.w || 1.2, h = q.h || 0.8, y = Number(q.y) || 1.45, { c, s } = onWall(K, L, q.side, q.v, w + 0.1, [y - h / 2, y, y + h / 2], 0.045), k = c({ w, d: 0.06, h }), { pbox, letters, P } = k, W = { t: 'roomWood', c: '#6d5136' };
  pbox(-w / 2, w / 2, y - h / 2, y + h / 2, -0.012, 0.008, SLATE, 1, null, MATTE);
  // old chalk that never came off
  for (let i = 0; i < 6; i++) { const x = -w * 0.4 + w * 0.8 * hash(i, 1), z = y - h * 0.38 + h * 0.7 * hash(i, 2), a = 0.1 + 0.16 * hash(i, 3); K.quad(K.solid, [P(x - a, z - 0.03, 0.0086), P(x + a, z - 0.015, 0.0086), P(x + a, z + 0.03, 0.0086), P(x - a, z + 0.02, 0.0086)], k.N(0, 0, 1), K.C('#3b4041', 1), MATTE, null, false, true); }
  for (const e of [-1, 1]) { pbox(e < 0 ? -w / 2 - 0.045 : w / 2, e < 0 ? -w / 2 : w / 2 + 0.045, y - h / 2 - 0.045, y + h / 2 + 0.045, -0.016, 0.022, '#ffffff', 0.95, W, MATTE); const z = y + e * (h / 2 + 0.0225); pbox(-w / 2, w / 2, z - 0.0225, z + 0.0225, -0.016, 0.02, '#ffffff', 0.9, W, MATTE); }
  pbox(-w / 2, w / 2, y - h / 2 - 0.06, y - h / 2 - 0.045, 0.02, 0.07, '#ffffff', 0.9, W, MATTE);
  for (const [x, l, a] of [[-0.2, 0.06, CHALK], [0.02, 0.035, '#c9b27a'], [0.26, 0.045, CHALK]]) pbox(x, x + l, y - h / 2 - 0.045, y - h / 2 - 0.034, 0.04, 0.051, a, 1, null, MATTE);
  // by hand, so every letter sits a little off its neighbours; the title's underlined twice
  // (a piece's own x runs right to left as you face it, which is how the kit's `letters` lays a word)
  const lines = [q.title, ...(q.lines || [])].filter(Boolean).map((x) => String(x).toUpperCase()), row = (h - 0.12) / lines.length, big = Math.min(row * 0.62, ...lines.map((x) => (w - 0.16) / Math.max(0.01, legendWidth(x, 1))));
  lines.forEach((text, i) => {
    const hh = big * (i || !q.title ? 0.94 : 1), adv = legendWidth('MM', hh) - legendWidth('M', hh), full = adv * text.length, z = y + h / 2 - 0.06 - row * (i + 0.5), hex = i || !q.title ? CHALK : '#e4c877';
    [...text].forEach((ch, j) => { if (ch !== ' ') letters(ch, full / 2 - (j + 0.5) * adv + adv * 0.1 * (hash(i, j) - 0.5), z + hh * 0.16 * (hash(j, i + 5) - 0.5) + hh * 0.1 * Math.sin(j * 0.5 + i), 0.0095, hh * (0.9 + 0.2 * hash(j * 3, i)), hex, 0.78 + 0.3 * hash(j, i + 11)); });
    if (!i && q.title) for (const [d, e] of [[0.66, 0.5], [0.84, 0.42]]) K.quad(K.solid, [P(-full * e, z - hh * d, 0.0092), P(full * e, z - hh * (d - 0.07), 0.0092), P(full * e, z - hh * (d - 0.14), 0.0092), P(-full * e, z - hh * (d - 0.08), 0.0092)], k.N(0, 0, 1), K.C(hex, 0.9), MATTE, null, true, true);
  });
  // hung on two links of chain from spikes in the rock
  for (const e of [-1, 1]) { const [u, v] = P(e * w * 0.36, 0, 0.004), z = y + h / 2 + 0.045; R.tube([[u, v, z], [u, v, z + 0.11]], 0.006, STEEL, 0.9); R.rod([u - s * 0.02, v, z + 0.115], [u + s * 0.4, v, z + 0.15], 0.009, IRON, 1.1); }
}
function speaker(K, L, R, q) {
  const y = 1.42, { c, s, u } = onWall(K, L, q.side, q.v, 0.3, [1.2, 1.6, 2.1], 0.09), k = c({ w: 0.2, d: 0.2, h: 2 }), v = q.v, C = L.spec.cave, top = (C ? caveAt(C, v).crown : L.h) - 0.5;
  R.tube([[u - s * 0.075, v, y], [u - s * 0.02, v, y - 0.02], [u, v, y + 0.03], [u, v, top], [u + s * 0.7, v, top + 0.35]], 0.024, BRASS, 1, METAL, 10);
  for (const z of [y + 0.12, y + 0.62, Math.min(top - 0.05, y + 1.12)]) { R.collar([u, v, z], [0, 0, 1], 0.04, 0.032, BRASS, 1.2, METAL, 12); const w = Math.abs(rockAt(L, q.side, v, z)) + 0.05; K.box(Math.min(u, s * w), Math.max(u, s * w), v - 0.012, v + 0.012, z + 0.01, z + 0.03, IRON, 1.1, null, METAL); }
  // the mouth, flared, with the whistle in it on its chain
  const m = [u - s * 0.075, v, y]; for (const [d, r0, r1] of [[0, 0.026, 0.034], [0.018, 0.034, 0.052], [0.036, 0.052, 0.06]]) { const n = 14; for (let i = 0; i < n; i++) { const g = i / n * TAU, h = (i + 1) / n * TAU, p = (a, r, x) => [m[0] - s * x, v + Math.cos(a) * r, y + Math.sin(a) * r], a = (g + h) / 2; K.quad(K.solid, [p(g, r0, d), p(h, r0, d), p(h, r1, d + 0.018), p(g, r1, d + 0.018)], K.nrmOf(-s * 0.3, Math.sin(a) * 0.8, Math.cos(a) * 0.8), K.C(BRASS, 1.2), METAL, null, false, true); } }
  R.collar([m[0] - s * 0.02, v, y], [-s, 0, 0], 0.045, 0.028, '#2a2522', 1, GLOSS, 12); R.collar([m[0] - s * 0.065, v, y], [-s, 0, 0], 0.02, 0.012, BRASS, 1.3, METAL, 8);
  R.tube([[m[0] - s * 0.08, v, y - 0.01], [m[0] - s * 0.07, v + 0.03, y - 0.1], [m[0] - s * 0.03, v + 0.03, y - 0.06], [u, v + 0.02, y + 0.03]], 0.0028, BRASS, 1.1, METAL, 4);
  if (q.text) plateOf(k, q.text, 0, y + 0.3, 0.03, 0.036);
}
function tag(K, L, q) { const y = Number(q.y) || 1.6, { c } = onWall(K, L, q.side, q.v, 0.4, [y], 0.03, Number.isFinite(q.u) ? q.u : null); plateOf(c({ w: 0.4, d: 0.02, h: 0.1 }), q.text, 0, y, 0.006, q.h || 0.05); }
function junction(K, L, R, q) {
  const y = Number(q.y) || 1.9, { c, s, u } = onWall(K, L, q.side, q.v, 0.5, [y - 0.2, y, y + 0.2], 0.16), k = c({ w: 0.44, d: 0.2, h: 0.5 }), { pbox, P, rod } = k;
  // a box with its lid propped open under it: knife switches, fuses in china, and the wires bared to them
  pbox(-0.21, 0.21, y - 0.2, y + 0.2, -0.13, -0.09, '#34373a', 1, null, SATIN); for (const [a, b, e, f] of [[-0.21, -0.195, -0.2, 0.2], [0.195, 0.21, -0.2, 0.2], [-0.21, 0.21, -0.2, -0.185], [-0.21, 0.21, 0.185, 0.2]]) pbox(a, b, y + e, y + f, -0.09, 0, '#34373a', 1.25, null, SATIN);
  pbox(-0.18, 0.18, y - 0.17, y + 0.17, -0.09, -0.075, SLATE, 1.2, null, SATIN);
  for (const x of [-0.11, 0, 0.11]) { for (const z of [-0.1, 0.02]) pbox(x - 0.018, x + 0.018, y + z - 0.02, y + z + 0.02, -0.075, -0.045, COPPER, 1.3, null, METAL); rod([x, y - 0.1, -0.045], [x + (x ? 0 : 0.01), y + 0.03, x ? -0.045 : -0.004], 0.008, COPPER, 1.4, METAL, 6); pbox(x - 0.026, x + 0.026, y + 0.08, y + 0.15, -0.075, -0.03, CHINA, 1, null, GLOSS); }
  rod([-0.13, y + 0.035, -0.035], [0.13, y + 0.035, -0.035], 0.012, '#2a1d16', 1, GLOSS, 8);
  K.quad(K.solid, [P(-0.21, y - 0.2, 0.0), P(0.21, y - 0.2, 0.0), P(0.21, y - 0.36, 0.2), P(-0.21, y - 0.36, 0.2)], k.N(0, 0.8, 0.6), K.C('#43474a', 1.1), SATIN, null, false, true); K.quad(K.solid, [P(-0.21, y - 0.206, 0.0), P(0.21, y - 0.206, 0.0), P(0.21, y - 0.366, 0.2), P(-0.21, y - 0.366, 0.2)], k.N(0, -0.8, -0.6), K.C('#43474a', 0.8), SATIN, null, false, true);
  if (q.text) plateOf(k, q.text, 0, y + 0.25, -0.02, 0.034);
  for (const [i, x] of [-0.14, -0.05, 0.06, 0.13].entries()) R.tube([P(x, y + 0.17, -0.08), P(x * 1.1, y + 0.34, -0.06), P(x * 1.3 + 0.03 * (hash(i, 4) - 0.5), (q.up || y + 0.6), -0.03)], 0.012 + 0.004 * hash(i, 5), SHEATH[i][0], 1, SATIN, 6);
  R.rod([u + s * 0.12, q.v, y], [u + s * 0.45, q.v, y], 0.03, IRON, 1);
}
function toolBoard(K, L, R, q) {
  const w = q.w || 1.5, h = q.h || 0.9, y = Number(q.y) || 1.5, { c, s } = onWall(K, L, q.side, q.v, w + 0.05, [y - h / 2, y, y + h / 2], 0.05), k = c({ w, d: 0.1, h }), { pbox, rod, lat, face } = k, n = 5;
  for (let i = 0; i < n; i++) pbox(-w / 2, w / 2, y - h / 2 + h * i / n + 0.003, y - h / 2 + h * (i + 1) / n - 0.003, -0.02, 0.004, '#ffffff', 0.8 + 0.22 * hash(i, 6), { t: 'roomWood', c: '#7a6246' }, MATTE);
  for (const x of [-w * 0.36, w * 0.36]) { pbox(x - 0.03, x + 0.03, y - h / 2 - 0.02, y + h / 2 + 0.02, -0.045, -0.02, '#ffffff', 0.7, { t: 'roomWood', c: '#5a4632' }, MATTE); const [u, v] = k.P(x, 0, -0.03); for (const z of [-0.3, 0.3]) R.rod([u, v, y + z], [u + s * 0.5, v, y + z], 0.012, IRON, 1); }
  // each tool on its peg, over its own outline in white paint, a finger's width bigger
  const ghost = (x0, x1, y0, y1) => pbox(x0 - 0.011, x1 + 0.011, y0 - 0.011, y1 + 0.011, 0.004, 0.0052, '#cfc8b4', 0.85, null, MATTE), peg = (x, z) => rod([x, z, 0], [x, z, 0.05], 0.006, IRON, 1.2);
  const hammer = (x, z, tool) => { ghost(x - 0.012, x + 0.012, z - 0.3, z); ghost(x - 0.075, x + 0.075, z - 0.02, z + 0.035); if (!tool) return; pbox(x - 0.012, x + 0.012, z - 0.3, z, 0.02, 0.042, '#ffffff', 1.05, { t: 'roomWood', c: '#a8814f' }, SATIN); pbox(x - 0.07, x + 0.035, z - 0.018, z + 0.03, 0.012, 0.052, '#5c6063', 1.1, null, METAL); pbox(x + 0.035, x + 0.075, z - 0.008, z + 0.02, 0.02, 0.044, '#5c6063', 1.2, null, METAL); peg(x - 0.03, z - 0.03); peg(x + 0.03, z - 0.03); };
  const spanner = (x, z, l) => { ghost(x - 0.01, x + 0.01, z - l, z); ghost(x - 0.026, x + 0.026, z - 0.02, z + 0.036); pbox(x - 0.009, x + 0.009, z - l, z, 0.014, 0.022, STEEL, 1.1, null, METAL); for (const e of [-1, 1]) pbox(x + (e < 0 ? -0.026 : 0.01), x + (e < 0 ? -0.01 : 0.026), z - 0.006, z + 0.034, 0.013, 0.023, STEEL, 1.2, null, METAL); pbox(x - 0.026, x + 0.026, z - 0.018, z - 0.002, 0.013, 0.023, STEEL, 1.15, null, METAL); lat(x, 0.018, [[0, z - l - 0.004], [0.018, z - l - 0.004], [0.018, z - l + 0.012], [0, z - l + 0.012]], STEEL, 1, 10, METAL); peg(x, z - 0.028); };
  const top = y + h / 2 - 0.1;
  hammer(-w / 2 + 0.16, top, true); hammer(-w / 2 + 0.36, top, false);
  for (let i = 0; i < 6; i++) spanner(-w / 2 + 0.56 + i * 0.075, top, 0.3 - i * 0.032);
  // a bow saw, tin snips and a brace
  const sx = w / 2 - 0.3; ghost(sx - 0.2, sx + 0.2, top - 0.17, top - 0.15); k.tube([[sx - 0.2, top - 0.16, 0.025], [sx - 0.2, top - 0.02, 0.025], [sx - 0.12, top + 0.03, 0.025], [sx + 0.14, top + 0.03, 0.025], [sx + 0.2, top - 0.04, 0.025], [sx + 0.2, top - 0.16, 0.025]], 0.01, RED, 1.1, SATIN, 6); face([[sx - 0.2, top - 0.168, 0.026], [sx + 0.2, top - 0.168, 0.026], [sx + 0.2, top - 0.15, 0.026], [sx - 0.2, top - 0.15, 0.026]], [sx, top, -1], STEEL, 1.2, METAL); peg(sx, top + 0.018);
  const low = y - h / 2 + 0.34, bx = w / 2 - 0.42; k.tube([[bx, low, 0.03], [bx, low - 0.07, 0.03], [bx + 0.09, low - 0.09, 0.03], [bx + 0.09, low - 0.18, 0.03], [bx, low - 0.2, 0.03], [bx, low - 0.29, 0.03]], 0.009, STEEL, 1.1, METAL, 6); lat(bx, 0.03, [[0, low], [0.03, low], [0.034, low + 0.02], [0, low + 0.035]], '#5a3a22', 1.1, 12, GLOSS); peg(bx, low - 0.02);
  for (const e of [-1, 1]) { const x = w / 2 - 0.16; rod([x, low - 0.1, 0.02], [x + e * 0.035, low + 0.02, 0.02], 0.008, STEEL, 1.15); rod([x, low - 0.1, 0.02], [x - e * 0.045, low - 0.27, 0.02], 0.011, '#7a2a20', 1.1, SATIN); }
  // tins of screws along a ledge
  pbox(-w / 2 + 0.06, w / 2 - 0.62, y - h / 2 + 0.06, y - h / 2 + 0.08, 0, 0.11, '#ffffff', 0.95, { t: 'roomWood', c: '#6d5136' }, MATTE);
  const tins = ['#7a3a2a', '#8a8c86', '#3d5a50', '#a8843c', '#8a8c86', '#54616e'];
  for (let i = 0; i < 6 && -w / 2 + 0.13 + i * 0.115 < w / 2 - 0.66; i++) { const x = -w / 2 + 0.13 + i * 0.115, z = y - h / 2 + 0.08, r = 0.036 + 0.008 * hash(i, 8), t = 0.08 + 0.04 * hash(i, 7); lat(x, 0.055, [[r, z], [r, z + t], [r - 0.004, z + t], [r - 0.006, z + t - 0.02], [0, z + t - 0.02]], tins[i], 0.95, 14, METAL); lat(x, 0.055, [[r + 0.0008, z + t * 0.3], [r + 0.0008, z + t * 0.72]], '#d8cfb6', 0.95, 14, MATTE); }
}

// ── the furniture ──
// a machine with its covers off: relays, valves, a drum memory and the gears that turn it, wet cells at the bottom
function covers(c) {
  const { K, pbox, rod, lat, tube, face, glass, fit, hw, hd, h, r, on, P, N, letters, p } = c, F0 = '#4d5154', z1 = hd - 0.03, z0 = -hd + 0.03;
  for (const x of [-1, 1]) for (const z of [-1, 1]) { const X = x * (hw - 0.02), Z = z * (hd - 0.02); pbox(X - 0.02, X + 0.02, 0, h, Z - 0.004 - (z > 0 ? 0 : 0.012), Z + 0.004 + (z > 0 ? 0.012 : 0), F0, 1.05, null, METAL); pbox(X - (x > 0 ? -0.012 : 0.02), X + (x > 0 ? 0.02 : -0.012), 0, h, Z - 0.02, Z + 0.02, F0, 0.95, null, METAL); }
  pbox(-hw, hw, h - 0.02, h, -hd, hd, F0, 1.1, null, METAL); pbox(-hw + 0.02, hw - 0.02, 0.1, h - 0.02, z0 - 0.01, z0 + 0.01, '#23282a', 1, null, SATIN);
  const Y = [0.1, 0.5, 0.86, 1.2, 1.55].map((y) => y * h / 1.95);
  for (const y of Y) { pbox(-hw + 0.02, hw - 0.02, y - 0.022, y, z0, z1, '#5b6063', 0.95, null, METAL); pbox(-hw + 0.01, hw - 0.01, y - 0.036, y + 0.004, z1, z1 + 0.012, F0, 1.2, null, METAL); }
  const loom = (x, a, b, hex, o) => tube([[x, a, z1 - 0.05], [x + o * 0.4, a + (b - a) * 0.25, z1 + 0.015], [x + o, a + (b - a) * 0.6, z1 + 0.02], [x + o * 0.7, b, z1 - 0.05]], 0.005, hex, 1, SATIN, 5);
  // wet cells: glass jars, lead plates, green round the terminals
  const cells = Math.max(3, Math.floor((2 * hw - 0.1) / 0.17));
  for (let i = 0; i < cells; i++) { const x = -hw + 0.12 + i * (2 * hw - 0.24) / (cells - 1), y = Y[0], z = z1 - 0.12; for (const q of [-0.03, -0.01, 0.01, 0.03]) pbox(x + q - 0.004, x + q + 0.004, y + 0.03, y + 0.2, z - 0.05, z + 0.05, '#5a5a5c', 1, null, MATTE); glass(x, z, [[0.066, y], [0.07, y + 0.02], [0.07, y + 0.25], [0.064, y + 0.27]], 10); pbox(x - 0.062, x + 0.062, y + 0.25, y + 0.268, z - 0.062, z + 0.062, '#6a4a30', 1, null, SATIN); for (const q of [-0.03, 0.03]) lat(x + q, z, [[0.009, y + 0.268], [0.009, y + 0.3], [0, y + 0.3]], q < 0 ? '#6f9a80' : COPPER, 1.2, 8, METAL); if (i) tube([[x - 0.03, y + 0.297, z], [x - 0.08, y + 0.32, z + 0.02], [x - (2 * hw - 0.24) / (cells - 1) + 0.03, y + 0.297, z]], 0.007, i % 2 ? RUBBER : RED, 1, SATIN, 5); }
  // the drum: a brass barrel full of pegs, its reading heads, and the train that turns it
  { const y = Y[1] + 0.15, z = z1 - 0.15, a = -hw + 0.12, b = hw * 0.36, R0 = 0.098; const pt = (x, g, q) => P(x, y + Math.sin(g) * q, z + Math.cos(g) * q), n = 22;
    for (let i = 0; i < n; i++) { const g = i / n * TAU, e = (i + 1) / n * TAU, m = (g + e) / 2; K.quad(K.solid, [pt(a, g, R0), pt(a, e, R0), pt(b, e, R0), pt(b, g, R0)], N(0, Math.sin(m), Math.cos(m)), K.C(BRASS, i % 2 ? 1 : 1.06), METAL, null, false, true); for (const [x, s] of [[a, -1], [b, 1]]) K.quad(K.solid, [pt(x, 0, 0), pt(x, g, R0), pt(x, e, R0), pt(x, e, R0)], N(s, 0, 0), K.C(BRASS, 0.8), METAL, null, false, true); }
    for (let i = 0; i < 16; i++) for (let j = 0; j < 7; j++) if (hash(i * 3.1, j) > 0.5) { const x = a + 0.03 + i * (b - a - 0.06) / 15, g = -0.7 + j * 0.42; rod([x, y + Math.sin(g) * R0, z + Math.cos(g) * R0], [x, y + Math.sin(g) * (R0 + 0.012), z + Math.cos(g) * (R0 + 0.012)], 0.0036, STEEL, 1.3, METAL, 4); }
    rod([a - 0.05, y, z], [hw - 0.06, y, z], 0.013, STEEL, 1.1, METAL, 8); pbox(a, b, y + 0.12, y + 0.14, z + 0.04, z + 0.06, STEEL, 1, null, METAL); for (let i = 0; i < 16; i++) { const x = a + 0.03 + i * (b - a - 0.06) / 15; rod([x, y + 0.13, z + 0.05], [x, y + 0.085, z + 0.075], 0.003, COPPER, 1.4, METAL, 4); }
    const gear = (x, gy, gz, q, teeth, hex) => { const at = (g, e, w) => P(x + w, gy + Math.sin(g) * e, gz + Math.cos(g) * e); for (let i = 0; i < teeth * 2; i++) { const g = i / (teeth * 2) * TAU, e = (i + 1) / (teeth * 2) * TAU, k = i % 2 ? q : q - 0.012, m = (g + e) / 2; K.quad(K.solid, [at(0, 0, 0.012), at(g, k, 0.012), at(e, k, 0.012), at(e, k, 0.012)], N(1, 0, 0), K.C(hex, 1.1), METAL, null, false, true); K.quad(K.solid, [at(g, k, -0.012), at(e, k, -0.012), at(e, k, 0.012), at(g, k, 0.012)], N(0, Math.sin(m), Math.cos(m)), K.C(hex, 0.95), METAL, null, false, true); } };
    gear(hw * 0.52, y, z, 0.115, 22, BRASS); gear(hw * 0.52 + 0.03, y + 0.02, z - 0.13, 0.05, 11, STEEL); gear(hw * 0.76, y - 0.03, z, 0.085, 17, COPPER);
    lat(hw * 0.74, z - 0.02, [[0, Y[1]], [0.05, Y[1]], [0.05, Y[1] + 0.05], [0, Y[1] + 0.05]], '#3b4a44', 1, 14, SATIN); }
  // two rows of relays, each a coil and its contacts, and a row of valves alight between them
  for (const [row, y] of [[0, Y[2]], [1, Y[4]]]) { const n = Math.floor((2 * hw - 0.12) / 0.085); for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) { const x = -hw + 0.09 + i * (2 * hw - 0.18) / (n - 1), yy = y + 0.05 + j * 0.135, z = z1 - 0.06; if (yy + 0.06 > (row ? h - 0.03 : Y[3] - 0.03)) continue; pbox(x - 0.028, x + 0.028, yy - 0.045, yy + 0.055, z - 0.09, z - 0.05, '#2a2320', 1.1, null, SATIN); lat(x, z - 0.015, [[0, yy - 0.036], [0.021, yy - 0.036], [0.021, yy - 0.03], [0.017, yy - 0.029], [0.017, yy + 0.02], [0.021, yy + 0.021], [0.021, yy + 0.027], [0, yy + 0.027]], hash(i, j + row * 7) > 0.8 ? '#7a2f24' : COPPER, 1.1, 10, METAL); pbox(x - 0.02, x + 0.02, yy + 0.034 + (hash(i * 1.7, j + row) > 0.55 ? 0.006 : 0), yy + 0.04 + (hash(i * 1.7, j + row) > 0.55 ? 0.006 : 0), z - 0.06, z + 0.02, BRASS, 1.25, null, METAL); } }
  { const y = Y[3], n = Math.floor((2 * hw - 0.1) / 0.115); for (let i = 0; i < n; i++) { const x = -hw + 0.1 + i * (2 * hw - 0.2) / (n - 1), z = z1 - 0.08 - (i % 2) * 0.07, dead = i === 4; lat(x, z, [[0, y], [0.03, y], [0.03, y + 0.035], [0.024, y + 0.04], [0, y + 0.04]], '#2c211a', 1, 12, GLOSS); glass(x, z, [[0.026, y + 0.04], [0.032, y + 0.07], [0.032, y + 0.13], [0.02, y + 0.165], [0.006, y + 0.185]], 10); lat(x, z, [[0.014, y + 0.055], [0.014, y + 0.115], [0, y + 0.118]], '#6c6e70', 1, 8, METAL); if (on && !dead) lat(x, z, [[0.0155, y + 0.064], [0.0155, y + 0.1]], '#ff9a3c', 2.1, 8, GLOW); lat(x, z, [[0.0325, y + 0.128], [0.021, y + 0.164], [0.007, y + 0.1845]], '#3a3f42', 1.2, 10, METAL); } if (on) for (const x of [-hw * 0.5, hw * 0.5]) fit(x, y + 0.12, hd + 0.05, { k: 0.1, r: 0.5, shape: 'globe', tint: [1.5, 0.75, 0.32] }); }
  for (let i = 0; i < 9; i++) loom(-hw + 0.12 + i * (2 * hw - 0.26) / 8, Y[1] + 0.3 * hash(i, 1), Y[3] + 0.28 * hash(i, 2), [RUBBER, RED, '#b8a15a', '#3d5a50'][i % 4], 0.05 * (hash(i, 3) - 0.5));
  // its covers: one leaned on its side, one on the floor with the screws in the lid of a tin
  const lean = (x, z, w, t, a) => { const X = x + Math.sin(a) * t; face([[x, 0, z - w / 2], [x, 0, z + w / 2], [X, t * Math.cos(a), z + w / 2], [X, t * Math.cos(a), z - w / 2]], [0, 0.5, z], '#565b5e', 1, METAL); face([[x + 0.012 * Math.sign(x), 0, z - w / 2], [x + 0.012 * Math.sign(x), 0, z + w / 2], [X + 0.012 * Math.sign(x), t * Math.cos(a), z + w / 2], [X + 0.012 * Math.sign(x), t * Math.cos(a), z - w / 2]], [0, 0.5, z], '#565b5e', 1.05, METAL); };
  lean(hw + 0.2, 0.0, hd * 1.7, h * 0.62, -0.17);
  if (p.label) { const w = legendWidth(p.label.toUpperCase(), 0.05) + 0.09; pbox(-w / 2, w / 2, h + 0.0, h + 0.09, hd - 0.03, hd - 0.022, BRASS, 0.95, null, METAL); letters(p.label, 0, h + 0.045, hd - 0.0205, 0.05, '#1d1812'); }
  void r;
}
// the bench: a thick top on plate legs, a vice, a receiver in bits under a lamp, and whose tea it is
function fitbench(c) {
  const { K, pbox, rod, lat, tube, flat, glass, fit, hw, hd, h, on, face } = c, W = { t: 'roomWood', c: '#7d6143' }, t = h - 0.07;
  for (let i = 0; i < 4; i++) { const a = -hd + i * hd / 2; pbox(-hw, hw, t, h, a + 0.003, a + hd / 2 - 0.003, '#ffffff', 0.86 + 0.2 * hash(i, 5), W, MATTE); }
  pbox(-hw + 0.02, hw - 0.02, t - 0.12, t, hd - 0.07, hd - 0.03, '#ffffff', 0.8, W, MATTE); pbox(-hw + 0.02, hw - 0.02, t - 0.12, t, -hd + 0.03, -hd + 0.07, '#ffffff', 0.7, W, MATTE);
  for (const x of [-hw + 0.1, hw - 0.1]) { for (const z of [-hd + 0.08, hd - 0.08]) pbox(x - 0.045, x + 0.045, 0, t, z - 0.045, z + 0.045, '#ffffff', 0.8, W, MATTE); pbox(x - 0.03, x + 0.03, 0.16, 0.24, -hd + 0.08, hd - 0.08, '#ffffff', 0.75, W, MATTE); }
  pbox(-hw + 0.1, hw - 0.1, 0.2, 0.225, -hd + 0.06, hd - 0.1, '#ffffff', 0.72, W, MATTE);
  // under it: coils of cable, a tin trunk
  for (const [x, z, r] of [[-hw * 0.55, 0, 0.17], [-hw * 0.5, 0.03, 0.15]]) for (let k = 0; k < 4; k++) { const n = 16, y = 0.245 + k * 0.028 + (r < 0.16 ? 0.1 : 0); tube(Array.from({ length: n + 1 }, (_, i) => [x + Math.cos(i / n * TAU) * r, y, z + Math.sin(i / n * TAU) * r]), 0.015, r < 0.16 ? '#5c2a22' : RUBBER, 1, SATIN, 5); }
  pbox(hw * 0.12, hw * 0.72, 0.226, 0.46, -hd * 0.6, hd * 0.55, '#3f4d48', 1, null, SATIN); pbox(hw * 0.11, hw * 0.73, 0.42, 0.44, -hd * 0.62, hd * 0.57, '#3f4d48', 1.25, null, SATIN); pbox(hw * 0.4, hw * 0.44, 0.38, 0.43, hd * 0.55, hd * 0.55 + 0.012, BRASS, 1.1, null, METAL);
  // the vice
  { const x = -hw + 0.26, z = hd - 0.12; pbox(x - 0.08, x + 0.08, h, h + 0.03, z - 0.12, z + 0.06, '#3c4a52', 1, null, SATIN); pbox(x - 0.045, x + 0.045, h + 0.03, h + 0.12, z - 0.1, z + 0.02, '#3c4a52', 1.05, null, SATIN); pbox(x - 0.075, x + 0.075, h + 0.09, h + 0.165, z - 0.03, z + 0.02, '#3c4a52', 1.2, null, SATIN); pbox(x - 0.075, x + 0.075, h + 0.09, h + 0.165, z + 0.05, z + 0.1, '#3c4a52', 1.2, null, SATIN); rod([x, h + 0.07, z - 0.08], [x, h + 0.07, z + 0.18], 0.017, STEEL, 1.1); rod([x - 0.08, h + 0.05, z + 0.17], [x + 0.08, h + 0.09, z + 0.17], 0.007, STEEL, 1.2); pbox(x - 0.03, x + 0.03, h + 0.12, h + 0.26, z + 0.024, z + 0.046, COPPER, 1.2, null, METAL); }
  // the receiver: a chassis on its side, its valves out in a row, its coils showing
  { const x = 0.1, z = -0.02; pbox(x - 0.24, x + 0.24, h, h + 0.02, z - 0.16, z + 0.14, '#9a9c98', 1, null, METAL); pbox(x - 0.24, x + 0.24, h + 0.02, h + 0.2, z - 0.165, z - 0.15, '#2a2624', 1, null, GLOSS); for (let i = 0; i < 3; i++) { lat(x - 0.15 + i * 0.1, z - 0.06, [[0, h + 0.02], [0.03, h + 0.02], [0.03, h + 0.09], [0, h + 0.09]], i === 1 ? '#4a4d50' : COPPER, 1.1, 14, METAL); } for (let i = 0; i < 3; i++) { const vx = x - 0.16 + i * 0.09; lat(vx, z + 0.05, [[0, h + 0.02], [0.022, h + 0.02], [0.022, h + 0.045], [0, h + 0.045]], '#2c211a', 1, 10, GLOSS); glass(vx, z + 0.05, [[0.02, h + 0.045], [0.025, h + 0.07], [0.022, h + 0.12], [0.004, h + 0.145]], 10); } for (let i = 0; i < 7; i++) tube([[x + 0.05 + i * 0.025, h + 0.022, z + 0.1], [x + 0.08 + i * 0.022, h + 0.05 + 0.04 * hash(i, 1), z + 0.08], [x + 0.18 - i * 0.01, h + 0.022, z - 0.02]], 0.0028, [RED, RUBBER, '#b8a15a', '#3d5a50'][i % 4], 1.1, SATIN, 4); }
  // an oil lamp with a green tin shade, on an arm over the work
  { const x = 0.42, z = -hd + 0.1; lat(x, z, [[0, h], [0.075, h], [0.08, h + 0.012], [0.03, h + 0.03], [0, h + 0.03]], '#3a3b3c', 1.1, 16, SATIN); tube([[x, h + 0.02, z], [x, h + 0.42, z], [x - 0.12, h + 0.52, z + 0.09]], 0.008, BRASS, 1, METAL, 6); const lx = x - 0.14, lz = z + 0.11, ly = h + 0.4; lat(lx, lz, [[0.11, ly], [0.1, ly + 0.03], [0.045, ly + 0.1], [0.024, ly + 0.12], [0, ly + 0.12]], '#2f5a48', 1.05, 18, GLOSS); lat(lx, lz, [[0.106, ly + 0.002], [0.096, ly + 0.03], [0.04, ly + 0.095]], '#e9e2cc', on ? 1.2 : 1, 18, SATIN); if (on) { lat(lx, lz, [[0.006, ly + 0.012], [0.017, ly + 0.03], [0.012, ly + 0.055], [0, ly + 0.075]], '#ffc468', 2.4, 10, GLOW); fit(lx, ly - 0.02, lz, { k: 0.55, r: 0.7, shape: 'down', tint: FLAME }); } }
  // a mug, a notebook held open with a spanner, a tin of screws and what's rolled out of it
  { const x = -0.34, z = 0.12; lat(x, z, [[0, h], [0.038, h], [0.041, h + 0.085], [0.037, h + 0.085], [0.034, h + 0.07], [0, h + 0.07]], '#d8d2c0', 1, 16, GLOSS); lat(x, z, [[0.0415, h + 0.078], [0.0415, h + 0.0855]], '#33506a', 1, 16, GLOSS); lat(x, z, [[0, h + 0.0702], [0.034, h + 0.0702]], '#3a2416', 1, 12, GLOSS); }
  flat([[hw - 0.5, 0.02], [hw - 0.32, 0.05], [hw - 0.35, 0.3], [hw - 0.53, 0.27]], h + 0.01, '#ddd3b8', 1); flat([[hw - 0.32, 0.05], [hw - 0.14, 0.08], [hw - 0.17, 0.33], [hw - 0.35, 0.3]], h + 0.012, '#e4dac0', 1); for (let i = 0; i < 6; i++) { flat([[hw - 0.505 + i * -0.004, 0.06 + i * 0.035], [hw - 0.36 - i * 0.004, 0.083 + i * 0.035], [hw - 0.361 - i * 0.004, 0.089 + i * 0.035], [hw - 0.506 - i * 0.004, 0.066 + i * 0.035]], h + 0.0112, '#4a4640', 1); }
  lat(hw - 0.24, -0.14, [[0.05, h], [0.05, h + 0.05], [0.046, h + 0.05], [0.044, h + 0.03], [0, h + 0.03]], '#8a8c86', 1, 16, METAL); for (let i = 0; i < 9; i++) { const x = hw - 0.36 + 0.16 * hash(i, 1), z = -0.06 + 0.1 * hash(i, 2), a = hash(i, 3) * TAU; rod([x, h + 0.004, z], [x + Math.cos(a) * 0.018, h + 0.004, z + Math.sin(a) * 0.018], 0.0028, BRASS, 1.2, METAL, 4); }
  void face; void K;
}
// a tractor's seat on a pipe: the pressed pan with its slots, on a flat spring, over a cast wheel for a foot
function tractorseat(c) {
  const { K, P, N, lat, rod, tube, h } = c, pan = (x, z) => { const X = x / 0.21, Z = z / 0.17; return h - 0.045 + 0.05 * Math.min(1, X * X * 0.7 + Math.max(0, -Z) ** 2 * 1.5) - 0.012 * Math.max(0, Z); };
  const M = 12, R = 4, at = (i, j) => { const a = i / M * TAU, q = j / R, x = Math.cos(a) * 0.21 * q, z = Math.sin(a) * 0.17 * q * (Math.sin(a) > 0 ? 1.05 : 1); return [x, pan(x, z), z]; };
  for (let j = 0; j < R; j++) for (let i = 0; i < M; i++) {
    if (j === 2 && i % 2) continue;   // the slots pressed through it
    const q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)], a = (i + 0.5) / M * TAU, t = 0.25 * (j + 0.5) / R;
    K.quad(K.solid, q.map((p) => P(...p)), N(-Math.cos(a) * t, 1, -Math.sin(a) * t), K.C('#7c2f22', 0.95 + 0.12 * hash(i, j)), SATIN, null, false, true); K.quad(K.solid, q.map((p) => P(p[0], p[1] - 0.004, p[2])), N(0, -1, 0), K.C('#4a2019', 0.7), SATIN, null, false, true);
  }
  tube(Array.from({ length: 25 }, (_, i) => { const p = at(i / 2, R); return [p[0], p[1] + 0.002, p[2]]; }), 0.008, '#8f3a2a', 1.1, SATIN, 6);
  tube([[0, h - 0.055, 0.02], [0, h - 0.1, -0.13], [0, h - 0.16, -0.15], [0, h - 0.19, 0]], 0.014, '#54585a', 1.1, METAL, 6);
  lat(0, 0, [[0.024, 0.03], [0.024, h - 0.2], [0.034, h - 0.19], [0.034, h - 0.16], [0, h - 0.16]], '#6f7274', 1, 12, METAL);
  tube(Array.from({ length: 19 }, (_, i) => [Math.cos(i / 18 * TAU) * 0.19, 0.022, Math.sin(i / 18 * TAU) * 0.19]), 0.018, '#3b3d40', 1.1, SATIN, 7);
  for (let i = 0; i < 5; i++) rod([0, 0.05, 0], [Math.cos(i / 5 * TAU) * 0.185, 0.024, Math.sin(i / 5 * TAU) * 0.185], 0.012, '#3b3d40', 1.1, SATIN, 6);
}
const WORKS_FORMS = Object.freeze({ covers, fitbench, tractorseat, ...WIRELESS_FORMS, ...STEAM_FORMS, ...QUARTERS_FORMS, ...WRAITH_FORMS });
/** One of this file's pieces of furniture, or false. */
export function drawWorksForm(K, F, p) { const f = WORKS_FORMS[p.form]; if (!f) return false; f(kitOf(K, F, p)); return true; }
