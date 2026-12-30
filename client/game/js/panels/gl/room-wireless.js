// THE LISTENING GEAR a hand-built works makes for itself (docs/proposals/blackdamp.md): a wall of receivers on iron staging,
// the board of pens that writes down what they hear, the post one operator sits at, and what goes with them: a map table, a
// periscope, lockers lined in copper for other people's radios, a jammer half built, a bench of machines to practise on, the
// set that drives a cloak, and a shaft with rungs in it. Furniture forms, drawn by room-works.js drawWorksForm.
//
// Pure: batches, no GL. ⚠ What moves on a piece (a reel, a pen's trace) is panels/room-works-live.js, and it reads where to
// put it from `bankPlan` and `penPlan` here, so the two can't come apart.
import { MAT } from './ballpark-mesh.js';
import { legend } from '../../../../shared/legend-font.js';
import { STEEL, BRASS, COPPER, CHINA, RUBBER, RED, OAK, PAPER, INK, WARM, cut, hash, wood, plateTex, dial, plateOf, spool, wheel, bolts, disc, valve, sag, mug, papers, tin, deskLamp, card } from './works-kit.js';

const { METAL, SATIN, MATTE, GLOSS, CLOTH } = MAT, TAU = Math.PI * 2, W0 = '#ffffff';
const PANELS = ['#33373a', '#2c3236', '#3c4f45', '#3a3630', '#40474c'];

// ── a wall of receivers ──
const TIER = 2.12, BAY = 1.5, SET = 0.62;
const KINDS = ['tuner', 'valves', 'reels', 'dials', 'coils', 'tuner', 'reels', 'valves', 'jacks', 'tuner'];
/** Every set in a bank: [{ kind, x0, x1, y0, y1, z, seed }] in the piece's own frame, and its reels [{ x, y, z, r, s }]. */
export function bankPlan(p) {
  const hw = p.w / 2, hd = p.d / 2, tiers = Math.max(1, Math.round(p.h / TIER)), n = Math.max(1, Math.round((p.w - 0.1) / BAY)), bw = (p.w - 0.1) / n, sets = [], reels = [], z = -hd + SET;
  for (let t = 0; t < tiers; t++) for (let b = 0; b < n; b++) {
    const x0 = -hw + 0.05 + b * bw + 0.05, x1 = x0 + bw - 0.1, y = t * TIER + (t ? 0.06 : 0.12), s = (p.seed || 1) + t * 31 + b * 7, cut = [0, 0.66, 1.16, 1.84];
    // three to a bay: a low one, a middle one at your hands, a tall one at your eyes, in no two bays the same
    const order = hash(s, 2) > 0.5 ? [0, 1, 2] : [1, 0, 2];
    let yy = y;
    for (let i = 0; i < 3; i++) {
      const h = cut[order[i] + 1] - cut[order[i]], kind = order[i] === 2 ? (hash(s, 9) > 0.45 ? 'reels' : KINDS[Math.floor(hash(s, 4) * 5)]) : KINDS[Math.floor(hash(s, i + 11) * KINDS.length)];
      const q = { kind: h < 0.55 && kind === 'reels' ? 'dials' : kind, x0, x1, y0: yy, y1: yy + h - 0.03, z, seed: s * 3 + i };
      sets.push(q); yy += h;
      if (q.kind === 'reels') { const r = Math.min((x1 - x0) * 0.225, (q.y1 - q.y0) * 0.36), cx = (x0 + x1) / 2, cy = q.y0 + (q.y1 - q.y0) * 0.58; for (const e of [-1, 1]) reels.push({ x: cx + e * (x1 - x0) * 0.25, y: cy, z: z + 0.052, r, s: q.seed + e }); }
    }
  }
  return { sets, reels, tiers, n, bw, hw, hd };
}
const knob = (c, x, y, z, r = 0.022, hex = '#17181a') => { spool(c, 'z', x, y, [[z, r * 1.25], [z + 0.004, r * 1.25], [z + 0.006, r], [z + 0.026, r * 0.86], [z + 0.027, 0]], hex, { surf: SATIN, n: 12 }); c.pbox(x - 0.0015, x + 0.0015, y, y + r * 0.8, z + 0.0275, z + 0.0282, '#e8e2d0', 1, null, MATTE); };
const lampAt = (c, x, y, z, hex, on) => { disc(c, [x, y, z + 0.006], [0, 0, 1], 0.0125, BRASS, 0.9, 10); disc(c, [x, y, z + 0.0085], [0, 0, 1], 0.0085, hex, on ? 2.2 : 0.35, 8, on ? 40 : GLOSS, on); };
function set(c, q, on) {
  const { pbox, rod, lat, tube, K, hd } = c, { x0, x1, y0, y1, z, seed: s } = q, w = x1 - x0, h = y1 - y0, cx = (x0 + x1) / 2, hx = PANELS[Math.floor(hash(s, 1) * PANELS.length)];
  const back = -hd + 0.06, far = (c.fine || 1) < 0.6;
  if (q.kind === 'valves' || q.kind === 'coils') {
    // no front on it at all: the shelves and what's on them
    pbox(x0, x1, y0, y1, back, back + 0.012, '#2a2c2e', 1, null, SATIN); for (const x of [x0, x1 - 0.02]) pbox(x, x + 0.02, y0, y1, back, z, STEEL, 0.7, null, METAL);
    if (q.kind === 'valves') {
      const rows = h > 0.6 ? 2 : 1, n = Math.floor((w - 0.1) / 0.145);
      for (let r = 0; r < rows; r++) {
        const y = y0 + 0.03 + r * h / rows, dead = Math.floor(hash(s, r) * n * 2); pbox(x0, x1, y - 0.02, y, back, z - 0.03, '#5b6063', 0.95, null, METAL); pbox(x0, x1, y - 0.045, y + 0.004, z - 0.032, z - 0.02, hx, 1.1, null, SATIN);
        for (let i = 0; i < n; i++) valve(c, x0 + 0.07 + i * (w - 0.14) / (n - 1), y, z - 0.13 - (i % 2) * 0.09, 1.15 + 0.4 * hash(s, i), on, i === dead);
        if (!far) for (let i = 0; i + 1 < n; i += 2) sag(c, [x0 + 0.07 + i * (w - 0.14) / (n - 1), y + 0.015, z - 0.05], [x0 + 0.07 + (i + 1) * (w - 0.14) / (n - 1), y + 0.015, z - 0.05], 0.03, 0.004, ['#7c3a30', '#b8a15a', '#3d5a50'][i % 3], 4);
      }
      return;
    }
    const y = y0 + 0.03, L = w > 1 ? 3 : 2; pbox(x0, x1, y0, y, back, z - 0.03, wood().c, 0.75, null, MATTE);
    for (let i = 0; i < L; i++) {
      const x = x0 + w * (i + 0.5) / L, r = 0.09 + 0.05 * hash(s, i), t = Math.min(h - 0.12, 0.26 + 0.3 * hash(s, i + 5)), zz = z - 0.2;
      lat(x, zz, [[r * 0.72, y], [r * 0.72, y + t + 0.04], [0, y + t + 0.04]], '#5a4632', 0.9, cut(c, 14), MATTE);
      const N = Math.round(t / (far ? 0.055 : 0.042)), e = far ? 6 : 7, P = []; for (let j = 0; j <= N * e; j++) { const g = j / e * TAU; P.push([x + Math.cos(g) * r, y + 0.03 + j / (N * e) * t, zz + Math.sin(g) * r]); } tube(P, far ? 0.012 : 0.009, COPPER, 1.15, METAL, far ? 3 : 4);
    }
    // a tuning condenser: brass vanes in brass vanes
    { const x = x0 + w * 0.5, yy = y1 - 0.16; if (h > 0.6) { for (let i = 0; i < 9; i++) pbox(x - 0.09 + i * 0.022, x - 0.086 + i * 0.022, yy - 0.09, yy + 0.05, z - 0.16, z - 0.05, BRASS, 0.9 + 0.1 * (i % 2), null, METAL); rod([x - 0.12, yy - 0.02, z - 0.1], [x + 0.12, yy - 0.02, z - 0.1], 0.008, STEEL); } }
    return;
  }
  // a sheet front, screwed on by hand
  pbox(x0, x1, y0, y1, z - 0.02, z, hx, 1, null, SATIN); pbox(x0 + 0.02, x1 - 0.02, y0, y1, back, z - 0.021, '#2a2c2e', 0.9, null, SATIN);
  for (const x of [x0 + 0.03, x1 - 0.03]) for (const y of [y0 + 0.03, y1 - 0.03]) disc(c, [x, y, z + 0.003], [0, 0, 1], 0.009, STEEL, 1.1, 8);
  if (q.kind === 'tuner') {
    const r = Math.min(0.19, h * 0.36), y = y0 + h * 0.57, tx = cx - w * 0.16;
    // a half-moon of paper with the marks on it, and a pointer somebody's hand has worn bright
    const fan = (r0, r1, a0, a1, dz, hex, k, n, su = MATTE) => { for (let i = 0; i < n; i++) { const g = a0 + (a1 - a0) * i / n, e = a0 + (a1 - a0) * (i + 1) / n, pt = (a, R) => c.P(tx + Math.cos(a) * R, y - r * 0.35 + Math.sin(a) * R, z + dz); K.quad(K.solid, [pt(g, r0), pt(e, r0), pt(e, r1), pt(g, r1)], c.N(0, 0, 1), K.C(hex, k), su, null, false, true); } };
    fan(0, r * 1.12, 0, Math.PI, 0.004, BRASS, 1, cut(c, 20, 8), METAL); fan(0, r * 1.05, 0.02, Math.PI - 0.02, 0.006, '#e8dcb8', on ? 1.2 : 0.9, cut(c, 20, 8));
    for (let i = 0; i <= 18; i += far ? 3 : 1) { const a = 0.12 + i / 18 * (Math.PI - 0.24); fan(r * (i % 3 ? 0.86 : 0.74), r, a - 0.008, a + 0.008, 0.0075, INK, 1, 1); }
    { const a = 0.4 + 2.2 * hash(s, 3); fan(0, r * 0.95, a - 0.012, a + 0.012, 0.009, RED, 1.1, 1); }
    knob(c, tx, y - r * 0.35, z + 0.004, 0.032);
    for (const [i, rr] of [[0, 0.075], [1, 0.05]]) { const kx = cx + w * (0.19 + i * 0.17), ky = y0 + h * 0.3; spool(c, 'z', kx, ky, [[z, 0.02], [z + 0.045, 0.02]], STEEL, { n: 8 }); wheel(c, [kx, ky, z + 0.05], 'z', rr, i ? '#26282a' : BRASS, 3); }
    for (let i = 0; i < 4; i++) lampAt(c, cx + w * 0.12 + i * 0.055, y1 - 0.06, z, ['#ffb04a', '#ffb04a', '#8fd6a0', '#ff5a3c'][i], on && hash(s, i + 20) > 0.4);
    card(c, ['north', 'high', 'the long one', 'cable 4', 'nerys', 'low sky', 'gate', 'do not tune', 'far bank'][Math.floor(hash(s, 6) * 9)], cx + w * 0.27, y0 + 0.055, z + 0.003, 0.018);
  } else if (q.kind === 'reels') {
    const r = Math.min(w * 0.225, h * 0.36), y = y0 + h * 0.58;
    for (const e of [-1, 1]) { const x = cx + e * w * 0.25, full = e < 0 ? 0.9 - 0.4 * hash(s, 8) : 0.5 + 0.4 * hash(s, 8); spool(c, 'z', x, y, [[z, r], [z + 0.006, r], [z + 0.0065, 0]], '#8d9092', { n: 24 }); spool(c, 'z', x, y, [[z + 0.006, r * full], [z + 0.04, r * full], [z + 0.0405, r * 0.3]], '#4a2c1c', { n: 24, surf: SATIN }); spool(c, 'z', x, y, [[z + 0.04, r * 0.3], [z + 0.056, r * 0.3], [z + 0.0565, 0]], '#c9ccce', { n: 12 }); }
    // the tape: down off one, past the heads, up on to the other
    const ty = y0 + h * 0.12, tp = [[cx - w * 0.25 - r * 0.7, y - 0.02, z + 0.024], [cx - w * 0.16, ty, z + 0.024], [cx + w * 0.16, ty, z + 0.024], [cx + w * 0.25 + r * 0.7, y - 0.02, z + 0.024]];
    for (let i = 0; i < 3; i++) c.face([[...tp[i].slice(0, 2), z + 0.008], [...tp[i + 1].slice(0, 2), z + 0.008], [...tp[i + 1].slice(0, 2), z + 0.036], [...tp[i].slice(0, 2), z + 0.036]], [cx, y0 + h * 3, z], '#5a3622', 1, SATIN);
    for (const x of [-0.07, 0, 0.07]) pbox(cx + x - 0.018, cx + x + 0.018, ty - 0.006, ty + 0.05, z, z + 0.045, x ? '#6a6e72' : BRASS, 1, null, METAL);
    for (const x of [-0.16, 0.16]) spool(c, 'z', cx + w * x, ty + 0.012, [[z, 0.014], [z + 0.044, 0.014], [z + 0.0445, 0]], STEEL, { n: 10 });
    lampAt(c, cx, y0 + h * 0.9, z, '#ff5a3c', on);
  } else if (q.kind === 'dials') {
    const n = Math.floor(w / 0.21), rows = h > 0.6 ? 2 : 1; for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) dial(K, null, c, x0 + w * (i + 0.5) / n, y0 + h * (j + 0.6) / rows, z + 0.006, 0.062, 0.15 + 0.7 * hash(s, i + j * 9));
    for (let i = 0; i < n; i++) knob(c, x0 + w * (i + 0.5) / n, y0 + 0.055, z, 0.018);
  } else {
    // a field of jacks, and the cords that say who's listening to what
    const n = Math.floor((w - 0.1) / (far ? 0.09 : 0.06)), rows = Math.max(2, Math.floor((h - 0.14) / 0.085)); pbox(x0 + 0.04, x1 - 0.04, y0 + 0.06, y1 - 0.05, z, z + 0.006, '#1a1b1c', 1, null, GLOSS);
    const at = (i, j) => [x0 + 0.07 + i * (w - 0.14) / (n - 1), y0 + 0.1 + j * (h - 0.2) / (rows - 1), z + 0.007];
    for (let j = 0; j < rows; j++) for (let i = 0; i < n; i++) disc(c, at(i, j), [0, 0, 1], 0.0095, BRASS, 0.85 + 0.3 * hash(i, j), 6);
    for (let k = 0; k < (far ? 3 : 6); k++) { const a = at(Math.floor(hash(s, k) * n), Math.floor(hash(k, s) * rows)), b = at(Math.floor(hash(s, k + 9) * n), Math.floor(hash(k + 9, s) * rows)); for (const q0 of [a, b]) c.rod(q0, [q0[0], q0[1], q0[2] + 0.045], 0.0085, ['#8e2b22', '#c9b04a', '#2b5a49', '#26282a'][k % 4], 1.1, SATIN, 6); sag(c, [a[0], a[1], a[2] + 0.045], [b[0], b[1], b[2] + 0.045], 0.11 + 0.08 * hash(k, 3), 0.0065, ['#8e2b22', '#c9b04a', '#2b5a49', '#26282a'][k % 4], 8); }
  }
}
function receivers(c) {
  const { p, pbox, rod, tube, fit, on, K } = c, B = bankPlan(p), { tiers, n, bw, hw, hd } = B, I = '#454a4d', top = tiers * TIER + 0.1;
  // the staging: posts, a floor to each tier, and a walk along the front of it with a rail you wouldn't lean on
  for (let b = 0; b <= n; b++) { const x = -hw + 0.05 + b * bw; pbox(x - 0.035, x + 0.035, 0, top, -hd, -hd + 0.05, I, 1, null, METAL); pbox(x - 0.035, x + 0.035, 0, top, -hd + SET - 0.02, -hd + SET + 0.028, I, 1.1, null, METAL); bolts(c, [x, 0.3, -hd + SET + 0.028], [x, top - 0.2, -hd + SET + 0.028], tiers * 3, [0, 0, 1], 0.011); if (b < n) rod([x, top - 0.1, -hd + 0.03], [x + bw, top - TIER, -hd + 0.03], 0.013, I); }
  for (let t = 0; t <= tiers; t++) {
    const y = t * TIER + (t ? 0.03 : 0.1), last = t === tiers; pbox(-hw, hw, y - 0.05, y, -hd, -hd + SET - 0.03, I, 0.9, null, METAL); if (!t || last) continue;
    pbox(-hw, hw, y - 0.03, y, -hd + SET + 0.03, hd, W0, 0.9, { t: 'roomChequer', c: '#9a9da0' }, METAL); pbox(-hw, hw, y - 0.13, y - 0.03, hd - 0.04, hd, I, 1.05, null, METAL);
    for (let b = 0; b <= n; b++) { const x = -hw + 0.05 + b * bw; tube([[x, y - 0.5, -hd + SET + 0.03], [x, y - 0.06, hd - 0.06]], 0.018, I, 1, METAL, 6); pbox(x - 0.018, x + 0.018, y, y + 0.98, hd - 0.038, hd - 0.004, I, 1.05, null, METAL); }
    for (const r of [0.5, 0.98]) rod([-hw, y + r, hd - 0.02], [hw, y + r, hd - 0.02], 0.017, r > 0.6 ? STEEL : I, 1.05);
    // a lamp under each walk, on what's below it
    for (let b = 0; b < n; b += 2) { const x = -hw + 0.05 + (b + 0.5) * bw, z = -hd + SET + 0.32, ly = y - 0.1; c.lat(x, z, [[0.085, ly - 0.05], [0.03, ly], [0.02, ly + 0.07], [0, ly + 0.07]], '#2f5a48', 1, 12, SATIN); if (on) { c.lat(x, z, [[0, ly - 0.075], [0.026, ly - 0.05], [0.016, ly - 0.02], [0, ly - 0.02]], '#ffc07a', 2.2, 8, 40); fit(x, ly - 0.09, z, { k: 0.5, r: 0.85, shape: 'globe', tint: WARM }); } }
  }
  // (five banks of these are the hall, and what's up past your reach is cut coarser: at full detail they were 700,000 vertices)
  const near = { ...c, fine: 0.7 }, far = { ...c, fine: 0.45, tube: (P, r, h, k, su) => c.tube(P, r, h, k, su, 3), lat: (x, z, q, h, k, n, su) => c.lat(x, z, q, h, k, Math.min(n || 6, 6), su), rod: (a, b, r, h, k, su) => c.rod(a, b, r, h, k, su, 4) };
  for (const q of B.sets) set(q.y0 > TIER ? far : near, q, on);
  // the ladder up to it, and the drop of cable that feeds it
  if (tiers > 1) { const x = hw - 0.42, H = (tiers - 1) * TIER + 1; for (const e of [-0.2, 0.2]) rod([x + e, 0, hd + 0.3], [x + e, H, hd + 0.03], 0.018, STEEL); for (let y = 0.28; y < H - 0.1; y += 0.28) rod([x - 0.2, y, hd + 0.3 - 0.27 * y / H], [x + 0.2, y, hd + 0.3 - 0.27 * y / H], 0.012, STEEL, 1.15); }
  for (let i = 0; i < 9; i++) sag(c, [-hw + 0.2 + i * (p.w - 0.4) / 8, top, -hd + 0.3], [-hw + 0.2 + (i + 1) * (p.w - 0.4) / 8, top, -hd + 0.3], 0.13 + 0.1 * hash(i, 2), 0.014, i % 3 ? RUBBER : '#6d3128', 6);
  if (p.label) plateOf(c, p.label, 0, TIER - 0.03, hd - 0.03 + (tiers > 1 ? 0.035 : 0), 0.045);
  void K;
}

// ── the pens ──
/** Where each of a pen board's strips is: `cols` by `rows`, in the piece's own frame. */
export const PEN_BAR = 0.86;   // how far up its paper a pen's coil sits, metres
export function penPlan(p) {
  const rows = 2, cols = p.pens?.length ? Math.ceil(p.pens.length / 2) : Math.max(4, Math.round((p.w - 0.3) / 0.46)), hw = p.w / 2, z = p.d / 2 - 0.16, sw = (p.w - 0.3) / cols, out = [], h = 0.98;
  for (let r = 0; r < rows; r++) for (let i = 0; i < cols; i++) out.push({ x0: -hw + 0.15 + i * sw + 0.018, x1: -hw + 0.15 + (i + 1) * sw - 0.018, y0: 0.72 + r * 1.32, y1: 0.72 + r * 1.32 + h });
  return { strips: out, rows, cols, z, sw, hw, h, penOf: (i) => (rows - 1 - Math.floor(i / cols)) * cols + i % cols, box: { x0: -hw + 0.15, x1: hw - 0.15, y0: 0.6, y1: 0.72 + 1.32 + h + 0.02 } };
}
function penboard(c) {
  const { p, pbox, rod, tube, fit, on } = c, B = penPlan(p), { hw, z, cols } = B, hd = p.d / 2, O = wood('#6d5136');
  pbox(-hw, hw, 0.14, p.h - 0.06, -hd, z - 0.03, W0, 0.62, O, MATTE); pbox(-hw - 0.05, hw + 0.05, p.h - 0.09, p.h, -hd, hd, W0, 0.95, O, SATIN); pbox(-hw - 0.05, hw + 0.05, 0, 0.14, -hd, hd - 0.06, W0, 0.7, O, SATIN);
  for (const x of [-hw, hw]) pbox(x - 0.05, x + 0.05, 0.1, p.h - 0.06, -hd, hd - 0.02, W0, 0.9, O, SATIN);
  for (let r = 0; r < B.rows; r++) {
    const y1 = B.strips[r * cols].y1, y0 = B.strips[r * cols].y0;
    // the shaft that turns every roll in the row, off one belt at the end, and the bar the pens ride on
    rod([-hw + 0.05, y1 + 0.085, z], [hw - 0.05, y1 + 0.085, z], 0.013, STEEL, 1.1); rod([-hw + 0.05, y0 + PEN_BAR - 0.08, z + 0.075], [hw - 0.05, y0 + PEN_BAR - 0.08, z + 0.075], 0.009, BRASS, 1);
    pbox(-hw + 0.05, hw - 0.05, y0 - 0.05, y0 - 0.03, z - 0.02, z + 0.06, BRASS, 0.8, null, METAL);
    for (let i = 0; i < cols; i++) {
      const q = B.strips[r * cols + i], cx = (q.x0 + q.x1) / 2, w = q.x1 - q.x0;
      spool(c, 'x', z, y1 + 0.085, [[q.x0, 0.02], [q.x0, 0.055 + 0.012 * hash(i, r)], [q.x1, 0.055 + 0.012 * hash(i, r)], [q.x1, 0.02]], PAPER, { surf: MATTE, n: 12 });
      pbox(q.x0, q.x1, y0 - 0.03, y1 + 0.05, z - 0.004, z, PAPER, 0.96, null, MATTE);
      // its pen's coil, and its name on a brass plate. The arm and the ink move (gl/works-live.js)
      { const name = p.pens?.[B.penOf(r * cols + i)]; if (name) plateOf(c, name, cx, y0 - 0.085, z + 0.03, 0.03); }
      spool(c, 'z', cx, y0 + PEN_BAR, [[z + 0.05, 0.022], [z + 0.09, 0.022], [z + 0.0905, 0]], '#26282a', { n: 10, surf: SATIN }); disc(c, [cx, y0 + PEN_BAR, z + 0.0915], [0, 0, 1], 0.012, COPPER, 1.2, 8);
      // where the paper goes when it's been written on
      if (!r) for (let j = 0; j < 4; j++) c.face([[q.x0, 0.2 + j * 0.018 + 0.02 * hash(i, j), z + 0.02], [q.x1, 0.2 + j * 0.018 + 0.02 * hash(j, i), z + 0.02], [q.x1, 0.2 + j * 0.018, z + 0.15], [q.x0, 0.2 + j * 0.018, z + 0.15]], [cx, -1, z], PAPER, 0.75 + 0.07 * j, MATTE);
    }
  }
  pbox(-hw + 0.05, hw - 0.05, 0.14, 0.44, hd - 0.07, hd - 0.05, W0, 0.85, O, MATTE);
  for (let i = 0; i < Math.round(p.w / 2.2); i++) { const x = -hw + p.w * (i + 0.5) / Math.round(p.w / 2.2), y = p.h + 0.16; tube([[x, p.h, -hd + 0.1], [x, y + 0.1, -hd + 0.12], [x, y + 0.08, hd + 0.16]], 0.012, BRASS, 0.9, METAL, 6); spool(c, 'x', hd + 0.16, y, [[x - 0.34, 0.08], [x + 0.34, 0.08]], '#2f5a48', { g0: -10, g1: 190, n: 10, surf: SATIN }); if (on) { spool(c, 'x', hd + 0.16, y - 0.01, [[x - 0.3, 0.02], [x + 0.3, 0.02]], '#ffc98a', { k: 2.1, surf: 40, n: 8 }); fit(x, y - 0.1, hd + 0.6, { k: 0.025, r: 1.1, shape: 'globe', tint: WARM }); } }
  if (p.label) plateOf(c, p.label, 0, 0.29, hd - 0.045, 0.05);
}

// ── where he sits ──
function listenpost(c) {
  const { p, pbox, rod, lat, tube, flat, on, K, hw, hd } = c, t = 0.76, O = wood('#6d5136');
  // three sides of a square: a desk in front of him and one at each hand, with the sets built up off the back of them
  pbox(-hw, hw, t - 0.05, t, -hd, -hd + 0.72, W0, 0.95, O, SATIN); for (const e of [-1, 1]) pbox(Math.min(e * hw, e * (hw - 0.5)), Math.max(e * hw, e * (hw - 0.5)), t - 0.05, t, -hd + 0.72, hd, W0, 0.95, O, SATIN);
  for (const x of [-hw + 0.05, hw - 0.05]) for (const z of [-hd + 0.05, hd - 0.05]) pbox(x - 0.035, x + 0.035, 0, t - 0.05, z - 0.035, z + 0.035, '#454a4d', 1, null, METAL);
  for (const e of [-1, 1]) pbox(e * (hw - 0.46) - 0.03, e * (hw - 0.46) + 0.03, 0, t - 0.05, hd - 0.08, hd - 0.02, '#454a4d', 1, null, METAL); pbox(-hw + 0.05, hw - 0.05, 0.1, t - 0.05, -hd + 0.03, -hd + 0.05, '#2a2c2e', 1, null, SATIN);
  const cc = { ...c, hd: hd + 0.02 }, q = (kind, x0, x1, y0, y1, seed) => set({ ...cc, hd: hd - 0.02 }, { kind, x0, x1, y0, y1, z: -hd + 0.3, seed }, on);
  q('tuner', -hw + 0.04, -hw * 0.34, t + 0.01, p.h, 5); q('tuner', -hw * 0.33, hw * 0.33, t + 0.01, p.h, 12); q('dials', hw * 0.34, hw - 0.04, t + 0.01, p.h, 8);
  // the key, the headphones' own long lead, the log he fills in without looking, and how long he's been here
  pbox(0.16, 0.28, t, t + 0.014, -hd + 0.5, -hd + 0.66, '#1c1d1f', 1, null, GLOSS); rod([0.22, t + 0.035, -hd + 0.52], [0.22, t + 0.035, -hd + 0.68], 0.005, BRASS, 1.2); lat(0.22, -hd + 0.68, [[0, t + 0.036], [0.018, t + 0.036], [0.018, t + 0.046], [0, t + 0.046]], '#17181a', 1, 10, GLOSS); for (const z of [0.53, 0.6]) lat(0.22, -hd + z, [[0.008, t + 0.014], [0.008, t + 0.045], [0, t + 0.045]], BRASS, 1, 8);
  papers(c, -0.12, t, -hd + 0.54, 0.3, 0.22, 7, 3); rod([-0.2, t + 0.025, -hd + 0.62], [-0.05, t + 0.025, -hd + 0.59], 0.004, '#a83a28', 1.1, SATIN, 5);
  for (let i = 0; i < 9; i++) pbox(-hw + 0.06 + (i % 3) * 0.012, -hw + 0.36 + (i % 3) * 0.012, t + i * 0.026, t + i * 0.026 + 0.024, hd - 0.42, hd - 0.06, ['#3c4a3e', '#5a3a2c', '#3a4048'][i % 3], 1, null, CLOTH);
  for (const [x, z, f] of [[0.62, 0.56, 1], [0.76, 0.6, 0], [0.69, 0.47, 0]]) mug(c, x, t, -hd + z, ['#d8d2c0', '#7f8f86', '#b9a37c'][Math.round(x * 10) % 3], !!f);
  for (let i = 0; i < 8; i++) mug(c, hw - 0.12 - (i % 2) * 0.1, t + Math.floor(i / 4) * 0.087, hd - 0.1 - (Math.floor(i / 2) % 2) * 0.11, ['#d8d2c0', '#b9a37c', '#7f8f86', '#9c4a3a'][i % 4], false);
  lat(hw - 0.3, 0.02, [[0, t], [0.075, t], [0.09, t + 0.018], [0.086, t + 0.018], [0.07, t + 0.006], [0, t + 0.006]], CHINA, 1, 16, GLOSS); pbox(hw - 0.33, hw - 0.27, t + 0.01, t + 0.05, -0.02, 0.05, '#a47c4c', 1, null, CLOTH);
  deskLamp(c, -hw * 0.62, t, -hd + 0.5, [0.16, 0.1], 0.36);
  tube([[0.02, t + 0.14, -hd + 0.31], [0.05, t + 0.02, -hd + 0.44], [-0.02, t + 0.012, -hd + 0.7], [0.02, t - 0.2, -hd + 0.76], [0.1, 0.03, -hd + 0.9], [0.3, 0.012, -0.1], [0.12, 0.012, 0.3], [-0.12, 0.012, 0.2]], 0.006, '#2c2320', 1, SATIN, 5); void K; void flat;
}

// ── the map ──
// Where things really are, in map tiles: a table is 480 of them across. The mountain, the towns, the wall round the city, and
// the roads between; Blackdamp is where the hole is burned.
const LAND = { x0: 730, x1: 1215, y0: 884, y1: 1072 };
const TOWNS = [['deadband', 786, 972, 7], ['coldwater', 912, 909, 0], ['the reach', 908, 1042, 9], ['scarletwastes', 1046, 957, 11], ['terminus', 1203, 940, 8], ['cinder', 742, 1058, 15]];
const ROADS = [[[812, 955], [850, 958], [870, 947]], [[818, 988], [860, 1014], [903, 1040]], [[911, 947], [918, 990], [910, 1042]], [[956, 940], [980, 952], [1000, 957]], [[1092, 957], [1150, 946], [1200, 940]], [[922, 1043], [975, 1010], [1000, 965]]];
const WATCH = [[884, 934, 15], [932, 930, 17], [960, 938, 12], [911, 950, 14], [866, 946, 9]];
const MARCH = [[786, 976], [812, 996], [834, 1006], [858, 996], [872, 980], [889, 983], [897, 972]];
function maptable(c) {
  const { p, pbox, rod, lat, flat, line, hw, hd, on, K } = c, h = p.h, O = wood('#6a4f34'), t = h - 0.06, W = p.w - 0.44, S = W / (LAND.x1 - LAND.x0), D = (LAND.y1 - LAND.y0) * S;
  const M = (x, y) => [(x - (LAND.x0 + LAND.x1) / 2) * S, (y - (LAND.y0 + LAND.y1) / 2) * S];
  for (let i = 0; i < 6; i++) pbox(-hw, hw, t, h, -hd + i * p.d / 6 + 0.002, -hd + (i + 1) * p.d / 6 - 0.002, W0, 0.82 + 0.14 * hash(i, 2), O, SATIN);
  for (const e of [-1, 1]) { pbox(-hw + 0.04, hw - 0.04, t - 0.12, t, e * (hd - 0.07) - 0.02, e * (hd - 0.07) + 0.02, W0, 0.7, O, MATTE); for (const x of [-hw + 0.14, 0, hw - 0.14]) lat(x, e * (hd - 0.12), [[0.03, 0], [0.045, 0.1], [0.06, 0.3], [0.042, 0.42], [0.055, t - 0.12], [0, t - 0.12]], '#5a4630', 1, 12, SATIN); }
  // six sheets that don't quite agree, laid edge to edge
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) { const a = -W / 2 - 0.05 + i * (W + 0.1) / 3, b = -D / 2 - 0.05 + j * (D + 0.1) / 2, o = 0.014 * (hash(i, j) - 0.5); flat([[a + 0.004, b + o], [a + (W + 0.1) / 3 - 0.004, b + o], [a + (W + 0.1) / 3 - 0.004, b + (D + 0.1) / 2 - 0.006 + o], [a + 0.004, b + (D + 0.1) / 2 - 0.006 + o]], h + 0.0015, '#d9c99e', 0.88 + 0.12 * hash(j, i + 3)); }
  const blob = (x, y, r, hex, k, yy, n = 14, sq = 0.8) => { const [a, b] = M(x, y), pts = Array.from({ length: n }, (_, i) => { const g = i / n * TAU, q = r * S * (0.8 + 0.4 * hash(i, x)); return [a + Math.cos(g) * q, b + Math.sin(g) * q * sq]; }); for (let i = 0; i < n; i += 2) flat([[a, b], pts[i], pts[(i + 1) % n], pts[(i + 2) % n]], yy, hex, k); };
  const ringAt = (x, y, r, w, hex, k = 1, n = 28, yy = h + 0.0035) => { const [a, b] = M(x, y); line(Array.from({ length: n + 1 }, (_, i) => [a + Math.cos(i / n * TAU) * r * S, b + Math.sin(i / n * TAU) * r * S]), yy, w, hex, k); };
  // the lake, the bay, and the mountain in hachures
  blob(772, 958, 13, '#8fa3a0', 0.9, h + 0.0025); blob(900, 893, 20, '#8fa3a0', 0.9, h + 0.0025, 14, 0.35);
  for (let i = 0; i < 44; i++) { const g = i / 44 * TAU, [a, b] = M(742, 1058), r0 = 0.045, r1 = 0.1 + 0.05 * hash(i, 4); if (b + Math.sin(g) * r1 < D / 2 + 0.03 && a + Math.cos(g) * r1 > -W / 2 - 0.03) line([[a + Math.cos(g) * r0, b + Math.sin(g) * r0], [a + Math.cos(g) * r1, b + Math.sin(g) * r1]], h + 0.003, 0.0035, '#5a4a36'); }
  for (const r of ROADS) line(r.map(([x, y]) => M(x, y)), h + 0.003, 0.007, '#7a5a3a');
  // the wall round the city, in red thread, and what each eye on it can see, in chalk
  for (let i = 0; i < 12; i++) { const g = i / 12 * TAU, [a, b] = M(912 + Math.cos(g) * 19, 909 + Math.sin(g) * 15), [a2, b2] = M(912 + Math.cos(g + TAU / 12) * 19, 909 + Math.sin(g + TAU / 12) * 15); rod([a, h + 0.026, b], [a2, h + 0.026, b2], 0.0016, '#b5261c', 1.2, MATTE, 4); rod([a, h, b], [a, h + 0.034, b], 0.0014, STEEL, 1.2, METAL, 4); K.ball(...c.P(a, 0, b).slice(0, 2), h + 0.036, 0.0055, '#b5261c', 1.1, 6, GLOSS); }
  for (const [x, y, r] of WATCH) { ringAt(x, y, r, 0.004, '#f1eee2', 1.1); ringAt(x, y, r * 0.55, 0.0025, '#f1eee2', 1); }
  for (const [name, x, y, r] of TOWNS) { const [a, b] = M(x, y); if (r) { blob(x, y, r * 0.5, '#4a3a28', 1, h + 0.0032, 10); } const [u, v] = [a, b + (y > 1020 ? -0.09 : 0.075)]; card3(c, name, u + (x > 1190 ? -0.1 : x < 750 ? 0.15 : 0), h + 0.004, v, 0.016); }
  // the way they mean to go: brass pins and white thread, as far as anybody's agreed, and the needle left in at the end of it
  MARCH.forEach(([x, y], i) => { const [a, b] = M(x, y); rod([a, h, b], [a, h + 0.05, b], 0.0018, BRASS, 1.2, METAL, 5); K.ball(...c.P(a, 0, b).slice(0, 2), h + 0.052, 0.006, BRASS, 1.2, 8, METAL); if (i) { const [a0, b0] = M(...MARCH[i - 1]); sag(c, [a0, h + 0.045, b0], [a, h + 0.045, b], 0.006, 0.0022, '#efe9da', 5); } });
  { const [a, b] = M(...MARCH[MARCH.length - 1]); sag(c, [a, h + 0.045, b], [a + 0.13, h + 0.006, b + 0.1], 0.0, 0.0018, '#efe9da', 4); rod([a + 0.13, h + 0.006, b + 0.1], [a + 0.2, h + 0.006, b + 0.12], 0.0018, STEEL, 1.4); c.lat(a + 0.24, b + 0.2, [[0, h], [0.024, h], [0.024, h + 0.004], [0.012, h + 0.008], [0.012, h + 0.04], [0.024, h + 0.044], [0.024, h + 0.048], [0, h + 0.048]], '#efe9da', 1, 12, CLOTH); }
  blob(786, 1029, 2.2, '#120d09', 1, h + 0.0045, 10, 1); ringAt(786, 1029, 2.9, 0.005, '#6a4a2a', 1, 14, h + 0.004);   // (and one place on it that isn't)
  // brass dividers walked across the desert, a rule, a glass, somebody's lunch
  { const a = 0.55, b = D * 0.3; rod([a, h + 0.004, b], [a + 0.07, h + 0.16, b - 0.03], 0.003, BRASS, 1.1); rod([a + 0.15, h + 0.004, b - 0.02], [a + 0.07, h + 0.16, b - 0.03], 0.003, BRASS, 1.1); K.ball(...c.P(a + 0.07, 0, b - 0.03).slice(0, 2), h + 0.162, 0.009, BRASS, 1.2, 8, METAL); pbox(1.05, 1.65, h, h + 0.006, D * 0.38, D * 0.38 + 0.035, BRASS, 0.9, null, METAL); }
  mug(c, hw - 0.12, h, hd - 0.14, '#7f8f86', true); mug(c, -hw + 0.13, h, -hd + 0.16, '#d8d2c0', false); for (const [x, z] of [[-hw + 0.1, hd - 0.3], [hw - 0.12, -hd + 0.3]]) papers(c, x, h, z, 0.15, 0.2, 5, x > 0 ? 6 : 2);
  void on;
}
// lettering lying flat on a top, on a slip of paper, read from the front
function card3(c, text, x, y, z, h) {
  const w = String(text).length * h * 0.86 + h; c.flat([[x - w / 2, z - h * 0.95], [x + w / 2, z - h * 0.95], [x + w / 2, z + h * 0.95], [x - w / 2, z + h * 0.95]], y, '#efe4c4', 1);
  legend({ plate: (ps, col) => c.K.quad(c.K.solid, ps.map(([a, b]) => c.P(x - a, y + 0.0012, z - b)), c.N(0, 1, 0), col, MATTE, null, true) }, String(text).toUpperCase(), 0, 0, h, c.K.C(INK), 0, 0);
}

// ── the rest of it ──
function periscope(c) {
  const { p, lat, pbox, tube, rod, h, K } = c, y = 1.5;
  lat(0, 0, [[0.09, y + 0.2], [0.09, h - 0.06], [0.17, h - 0.05], [0.17, h], [0, h]], BRASS, 0.9, 20, METAL); lat(0, 0, [[0, y - 0.24], [0.07, y - 0.24], [0.125, y - 0.2], [0.125, y + 0.17], [0.1, y + 0.22], [0.09, y + 0.22]], '#3a3d3f', 1.1, 20, SATIN);
  for (const yy of [y + 0.4, y + 0.62]) lat(0, 0, [[0.098, yy], [0.098, yy + 0.02], [0.09, yy + 0.02]], STEEL, 1.1, 20, METAL);
  spool(c, 'z', 0, y, [[0.1, 0.05], [0.19, 0.05], [0.2, 0.062], [0.24, 0.066], [0.242, 0.03]], '#1a1a1b', { surf: SATIN, n: 18 }); disc(c, [0, y, 0.2425], [0, 0, 1], 0.03, '#5f86a0', 1.3, 14, GLOSS);
  for (const e of [-1, 1]) { rod([e * 0.11, y - 0.08, 0], [e * 0.31, y - 0.08, 0], 0.016, STEEL); lat(e * 0.31, 0, [[0, y - 0.17], [0.02, y - 0.17], [0.024, y - 0.1], [0.02, y - 0.02], [0, y - 0.02]], '#4a3524', 1.1, 10, SATIN); }
  // a ring of bearings round it, cut with a file
  lat(0, 0, [[0.17, y + 0.26], [0.17, y + 0.275], [0.13, y + 0.275]], BRASS, 1.1, 24, METAL); for (let i = 0; i < 24; i++) { const g = i / 24 * TAU; tube([[Math.cos(g) * (i % 6 ? 0.155 : 0.14), y + 0.2765, Math.sin(g) * (i % 6 ? 0.155 : 0.14)], [Math.cos(g) * 0.169, y + 0.2765, Math.sin(g) * 0.169]], 0.0015, INK, 1, MATTE, 4); }
  void p; void K; void pbox;
}
function radiolockers(c) {
  const { p, pbox, face, hw, hd, h, rod, letters, K } = c, cols = Math.max(2, Math.round(p.w / 0.42)), rows = Math.max(2, Math.round((h - 0.2) / 0.42)), cw = (p.w - 0.04) / cols, ch = (h - 0.14) / rows, z = hd - 0.02;
  pbox(-hw, hw, 0, h, -hd, z, W0, 0.95, plateTex('#6d7478'), METAL); pbox(-hw - 0.02, hw + 0.02, h, h + 0.03, -hd, hd + 0.01, STEEL, 0.9, null, METAL);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x0 = -hw + 0.02 + i * cw + 0.015, x1 = x0 + cw - 0.03, y0 = 0.1 + j * ch + 0.012, y1 = y0 + ch - 0.024, open = (i === 1 && j === rows - 2) || (i === cols - 1 && j === 1), n = i + 1 + (rows - 1 - j) * cols;
    if (!open) { pbox(x0, x1, y0, y1, z, z + 0.014, W0, 1, plateTex('#8a9194'), METAL); bolts(c, [x0 + 0.02, y0 + 0.02, z + 0.014], [x1 - 0.02, y0 + 0.02, z + 0.014], 4, [0, 0, 1], 0.006, COPPER); bolts(c, [x0 + 0.02, y1 - 0.02, z + 0.014], [x1 - 0.02, y1 - 0.02, z + 0.014], 4, [0, 0, 1], 0.006, COPPER); disc(c, [(x0 + x1) / 2, y1 - 0.08, z + 0.016], [0, 0, 1], 0.036, BRASS, 1, 14); letters(String(n), (x0 + x1) / 2, y1 - 0.08, z + 0.017, 0.032, INK); rod([x1 - 0.05, y0 + ch * 0.4, z + 0.02], [x1 - 0.05, y0 + ch * 0.4 + 0.06, z + 0.02], 0.007, BRASS, 1.2); continue; }
    // one standing open: soldered copper inside, fingers of it round the door, and what's been left in it
    pbox(x0 + 0.004, x1 - 0.004, y0 + 0.004, y1 - 0.004, z + 0.001, z + 0.003, COPPER, 0.42, null, METAL); pbox(x0 + 0.004, x1 - 0.004, y0 + 0.004, y0 + 0.02, z, z + 0.016, COPPER, 1.2, null, METAL); pbox(x0 + 0.004, x1 - 0.004, y1 - 0.02, y1 - 0.004, z, z + 0.016, COPPER, 1.1, null, METAL); for (const x of [x0 + 0.004, x1 - 0.02]) pbox(x, x + 0.016, y0, y1, z, z + 0.016, COPPER, 1.05, null, METAL);
    pbox(x0 + 0.07, x0 + 0.17, y0 + 0.02, y0 + 0.2, z + 0.004, z + 0.05, '#26282b', 1.1, null, SATIN); rod([x0 + 0.15, y0 + 0.2, z + 0.03], [x0 + 0.15, y0 + 0.3, z + 0.03], 0.004, '#17181a'); pbox(x0 + 0.085, x0 + 0.155, y0 + 0.12, y0 + 0.17, z + 0.05, z + 0.052, '#5f6d64', 1, null, GLOSS);
    face([[x1 + 0.004, y0, z + 0.012], [x1 + 0.004, y1, z + 0.012], [x1 + 0.09, y1, z + cw * 0.92], [x1 + 0.09, y0, z + cw * 0.92]], [x1 + 2, y0, z], COPPER, 1, METAL); face([[x1 + 0.016, y0, z + 0.012], [x1 + 0.016, y1, z + 0.012], [x1 + 0.102, y1, z + cw * 0.92], [x1 + 0.102, y0, z + cw * 0.92]], [x1 - 2, y0, z], '#7d8487', 1, METAL);
  }
  if (p.label) plateOf(c, p.label, 0, 0.05, z + 0.006, 0.035); void K;
}
function jammer(c) {
  const { p, pbox, lat, rod, tube, hw, hd, h, on, K } = c, F = '#4d5154';
  // a truck to stand on, the big valve out of a broadcast mast, a coil like a chimney, and a horn it hasn't got the front of
  for (const x of [-1, 1]) for (const z of [-1, 1]) spool(c, 'x', z * (hd - 0.12), 0.09, [[x * (hw - 0.05) - 0.025, 0], [x * (hw - 0.05) - 0.025, 0.09], [x * (hw - 0.05) + 0.025, 0.09], [x * (hw - 0.05) + 0.025, 0]], RUBBER, { n: 14, surf: MATTE });
  pbox(-hw, hw, 0.16, 0.22, -hd, hd, W0, 0.9, plateTex('#767c80'), METAL); for (const x of [-hw + 0.03, hw - 0.03]) for (const z of [-hd + 0.03, hd - 0.03]) pbox(x - 0.018, x + 0.018, 0.22, h * 0.62, z - 0.018, z + 0.018, F, 1.05, null, METAL);
  for (const z of [-hd + 0.03, hd - 0.03]) rod([-hw + 0.03, h * 0.62, z], [hw - 0.03, h * 0.62, z], 0.016, F); for (const x of [-hw + 0.03, hw - 0.03]) rod([x, h * 0.62, -hd + 0.03], [x, h * 0.62, hd - 0.03], 0.016, F);
  for (let i = 0; i < 3; i++) { const x = -hw + 0.22 + i * 0.19; for (const q of [-0.03, 0, 0.03]) pbox(x + q - 0.004, x + q + 0.004, 0.26, 0.5, -0.16, 0.1, '#5a5a5c', 1, null, METAL); pbox(x - 0.07, x + 0.07, 0.22, 0.44, -0.18, 0.12, '#38463f', 0.8, null, GLOSS); lat(x, -0.03, [[0.014, 0.5], [0.014, 0.54], [0, 0.54]], COPPER, 1, 8); }
  const cx = hw - 0.32; lat(cx, 0, [[0.12, 0.22], [0.12, h * 0.9], [0, h * 0.9]], '#5a4632', 0.9, 18, MATTE); { const P = []; for (let j = 0; j <= 14 * 10; j++) { const g = j / 10 * TAU; P.push([cx + Math.cos(g) * 0.15, 0.3 + j / 140 * (h * 0.55), Math.sin(g) * 0.15]); } tube(P, 0.012, COPPER, 1.2, METAL, 5); }
  lat(cx, 0, [[0.05, h * 0.9], [0.05, h * 0.92], [0.17, h * 0.96], [0.17, h * 0.98], [0, h]], BRASS, 1, 20, METAL);
  valve(c, -hw + 0.3, 0.6, -0.05, 2.6, on); pbox(-hw + 0.06, -hw + 0.56, 0.58, 0.6, -0.2, 0.14, OAK, 0.9, null, MATTE);
  { const x = -hw + 0.2, y = h * 0.62, z = hd - 0.03; c.pbox(x - 0.16, x + 0.42, y - 0.24, y - 0.02, z, z + 0.012, '#33373a', 1, null, SATIN); dial(K, null, c, x - 0.04, y - 0.13, z + 0.018, 0.055, 0.05); dial(K, null, c, x + 0.12, y - 0.13, z + 0.018, 0.055, 0.6); disc(c, [x + 0.3, y - 0.13, z + 0.013], [0, 0, 1], 0.055, '#0c0c0d', 1, 14, MATTE); }   // (and a hole where the third goes)
  sag(c, [cx, h * 0.94, 0.1], [-hw + 0.3, 1.1, 0.0], 0.12, 0.011, '#8e2b22'); tube([[-hw + 0.3, 0.6, 0.12], [-hw + 0.1, 0.45, hd], [-hw - 0.15, 0.02, hd + 0.2], [-hw + 0.3, 0.015, hd + 0.35]], 0.012, RUBBER, 1, SATIN, 6);
  if (p.label) card(c, p.label, -hw + 0.33, h * 0.62 + 0.05, hd - 0.01, 0.026);
}
function practicebench(c) {
  const { p, pbox, rod, disc: _, hw, hd, h, on, K, letters, lat, tube, fit } = c, t = 0.86, O = wood('#7d6143');
  pbox(-hw, hw, t - 0.06, t, -hd, hd, W0, 0.95, O, SATIN); for (const x of [-hw + 0.08, hw - 0.08]) for (const z of [-hd + 0.08, hd - 0.08]) pbox(x - 0.04, x + 0.04, 0, t - 0.06, z - 0.04, z + 0.04, W0, 0.8, O, MATTE); pbox(-hw + 0.08, hw - 0.08, 0.2, 0.23, -hd + 0.06, hd - 0.06, W0, 0.7, O, MATTE);
  pbox(-hw, hw, t, h, -hd, -hd + 0.03, W0, 0.85, O, MATTE); const z = -hd + 0.03, n = 4, W = p.w / n;
  // four machines off somebody else's walls, screwed to a board, each with the scars of everybody who's learned on it
  for (let i = 0; i < n; i++) {
    const x = -hw + W * (i + 0.5), y = t + (h - t) * 0.52; plateOf(c, String(i + 1), x, h - 0.05, z + 0.006, 0.032);
    if (i === 0) { pbox(x - 0.09, x + 0.09, y - 0.16, y + 0.14, z, z + 0.05, '#3a4046', 1, null, SATIN); for (let a = 0; a < 3; a++) for (let b = 0; b < 4; b++) pbox(x - 0.06 + a * 0.044, x - 0.028 + a * 0.044, y - 0.13 + b * 0.04, y - 0.1 + b * 0.04, z + 0.05, z + 0.058, '#cfd2cf', 0.9, null, SATIN); pbox(x - 0.065, x + 0.065, y + 0.055, y + 0.11, z + 0.05, z + 0.052, on ? '#7fd8c8' : '#26343a', on ? 1.5 : 1, null, on ? 40 : GLOSS); }
    if (i === 1) { spool(c, 'z', x, y + 0.02, [[z, 0.05], [z + 0.1, 0.05]], '#8b9094', { n: 12 }); pbox(x - 0.08, x + 0.08, y - 0.06, y + 0.07, z + 0.1, z + 0.3, '#c8ccce', 0.9, null, SATIN); spool(c, 'z', x, y, [[z + 0.3, 0.045], [z + 0.33, 0.05], [z + 0.331, 0]], '#101214', { n: 16, surf: GLOSS }); disc(c, [x + 0.055, y + 0.045, z + 0.3015], [0, 0, 1], 0.008, '#ff4a3a', on ? 2.2 : 0.6, 8, on ? 40 : GLOSS, on); }
    if (i === 2) { pbox(x - 0.17, x + 0.17, y - 0.24, y + 0.2, z, z + 0.12, '#5b6f78', 0.95, null, SATIN); pbox(x - 0.12, x + 0.12, y + 0.02, y + 0.15, z + 0.12, z + 0.123, on ? '#3a6ad0' : '#1c2430', on ? 1.2 : 1, null, on ? 40 : GLOSS); pbox(x - 0.1, x + 0.1, y - 0.1, y - 0.08, z + 0.12, z + 0.13, '#111', 1, null, MATTE); pbox(x - 0.12, x + 0.12, y - 0.21, y - 0.14, z + 0.12, z + 0.125, '#22282b', 1, null, SATIN); }
    if (i === 3) { lat(x, z + 0.16, [[0, y - 0.12], [0.1, y - 0.1], [0.13, y], [0.08, y + 0.08], [0, y + 0.1]], '#6a7076', 1, 16, SATIN); for (let a = 0; a < 4; a++) { const g = a / 4 * TAU + 0.5; rod([x + Math.cos(g) * 0.1, y + 0.03, z + 0.16 + Math.sin(g) * 0.08], [x + Math.cos(g) * 0.23, y + 0.06, z + 0.16 + Math.sin(g) * 0.13], 0.01, '#3a3d40'); } disc(c, [x, y - 0.02, z + 0.29], [0, 0, 1], 0.03, '#141618', 1, 12, GLOSS); }
    for (let k = 0; k < 7; k++) pbox(x - 0.16 + 0.32 * hash(i, k), x - 0.158 + 0.32 * hash(i, k) + 0.012, t + 0.12 + 0.3 * hash(k, i), t + 0.123 + 0.3 * hash(k, i), z, z + 0.001, '#3a2c1c', 1, null, MATTE);
    sag(c, [x - 0.08, y - 0.2, z + 0.03], [x + 0.1, t + 0.02, z + 0.35], 0.05, 0.006, ['#8e2b22', '#c9b04a', '#2b5a49', '#26282a'][i], 6);
  }
  pbox(hw * 0.2, hw * 0.2 + 0.34, t, t + 0.09, -0.02, 0.22, '#26282b', 1, null, SATIN); pbox(hw * 0.2 + 0.03, hw * 0.2 + 0.31, t + 0.09, t + 0.093, 0.0, 0.2, '#454a4d', 1, null, METAL); for (let i = 0; i < 6; i++) lat(hw * 0.2 + 0.06 + i * 0.044, 0.1, [[0.012, t + 0.092], [0.012, t + 0.11], [0, t + 0.11]], i % 2 ? BRASS : RED, 1, 8);
  papers(c, -hw * 0.35, t, 0.12, 0.2, 0.26, 4, 5); tin(c, -hw + 0.18, t, 0.14, 0.05, 0.12, '#6a5a3c'); rod([-hw + 0.18, t + 0.05, 0.14], [-hw + 0.24, t + 0.24, 0.15], 0.006, '#a83a28', 1, SATIN, 6); deskLamp(c, 0.05, t, 0.05, [-0.14, 0.06], 0.34); void letters; void tube; void fit; void K;
}
/** Where a cloak set's rotor stands and how big it is, for what turns. */
export const rotorOf = (p) => ({ x: 0, y: p.h * 0.72, z: 0, r: 0.3 });
function cloakset(c) {
  const { p, pbox, lat, rod, tube, hw, hd, h, on, K, letters } = c, I = '#454a4d', n = 7, y = 0.62;
  pbox(-hw, hw, 0, 0.12, -hd, hd, W0, 0.7, plateTex('#6d7478'), METAL); pbox(-hw + 0.06, hw - 0.06, 0.12, y, -hd + 0.08, hd - 0.1, '#33373a', 1, null, SATIN); pbox(-hw, hw, y, y + 0.04, -hd + 0.02, hd - 0.02, '#1b1c1d', 1, null, GLOSS);
  // seven drums, one to a post, and the seven cables that go to them
  for (let i = 0; i < n; i++) {
    const x = -hw + 0.2 + i * (p.w - 0.4) / (n - 1), z = -hd + 0.26; lat(x, z, [[0.12, y + 0.04], [0.13, y + 0.06], [0.13, y + 0.5], [0.12, y + 0.53], [0.05, y + 0.54]], COPPER, 0.95, 18, METAL); for (let j = 0; j < 4; j++) lat(x, z, [[0.133, y + 0.12 + j * 0.1], [0.133, y + 0.13 + j * 0.1]], '#7d4527', 1, 18, METAL);
    lat(x, z, [[0.045, y + 0.54], [0.06, y + 0.57], [0.035, y + 0.6], [0.05, y + 0.63], [0.02, y + 0.68], [0, y + 0.68]], CHINA, 1, 12, GLOSS); tube([[x, y + 0.68, z], [x, h - 0.1, z - 0.04], [x, h + 0.35, -hd + 0.02]], 0.028, RUBBER, 1.1, SATIN, 8);
    disc(c, [x, y - 0.12, hd - 0.099], [0, 0, 1], 0.05, BRASS, 1, 16); letters(String(i + 1), x, y - 0.12, hd - 0.098, 0.045, INK); lampAt(c, x, y - 0.24, hd - 0.1, '#ffb04a', on); rod([x, y - 0.36, hd - 0.09], [x, y - 0.3, hd - 0.03], 0.008, STEEL); K.ball(...c.P(x, 0, hd - 0.03).slice(0, 2), y - 0.295, 0.016, i === 4 ? RED : '#17181a', 1.1, 8, GLOSS);
  }
  // the spindle the rotor turns on, between two standards
  const R = rotorOf(p); for (const e of [-1, 1]) { pbox(e * 0.2 - 0.02, e * 0.2 + 0.02, y + 0.04, R.y + 0.05, hd - 0.42, hd - 0.36, I, 1.1, null, METAL); spool(c, 'x', hd - 0.39, R.y, [[e * 0.2 - 0.03, 0.045], [e * 0.2 + 0.03, 0.045]], BRASS, { n: 14 }); }
  for (const x of [-hw + 0.3, hw - 0.3]) dial(K, null, c, x, y + 0.2, hd - 0.12, 0.09, 0.62); for (const x of [-hw + 0.3, hw - 0.3]) pbox(x - 0.02, x + 0.02, y + 0.04, y + 0.12, hd - 0.17, hd - 0.13, I, 1, null, METAL);
  for (const e of [-1, 1]) rod([-hw, h - 0.06, e * 0.03 - 0.1], [hw, h - 0.06, e * 0.03 - 0.1], 0.012, COPPER, 1.1);
  if (p.label) plateOf(c, p.label, 0, 0.17, hd - 0.094, 0.035);
}
// seven cables strapped round a pole, up out of the room; they come off the foot of it in a bunch and go along the floor
function mastcables(c) {
  const { pbox, rod, tube, h } = c;
  rod([0, 0, 0], [0, h, 0], 0.034, '#6b6f72', 1); pbox(-0.13, 0.13, 0, 0.02, -0.13, 0.13, '#54585b', 0.9, null, METAL);
  for (let i = 0; i < 7; i++) {
    const g = i / 7 * Math.PI * 2, x = Math.cos(g) * 0.078, z = Math.sin(g) * 0.078, o = 0.03 * (hash(i, 3) - 0.5), y1 = 0.22 + 0.05 * i;
    tube([[x, h, z], [x, h * 0.5, z], [x, y1, z], [x + 0.05, 0.08, z + 0.06], [0.2 + o, 0.028, -0.06 + i * 0.03]], 0.036, i % 3 ? RUBBER : '#4a2c26', 1.1, SATIN, 7);
  }
  for (let y = 0.7, k = 0; y < h - 0.3; y += 1.1, k++) pbox(-0.122, 0.122, y, y + 0.035, -0.122, 0.122, '#7d8487', 1, null, METAL);
  pbox(-0.128, -0.02, 1.42, 1.56, 0.04, 0.128, '#8d3a2e', 1, null, MATTE);   // (the rag)
}

export const WIRELESS_FORMS = Object.freeze({ receivers, penboard, listenpost, maptable, periscope, radiolockers, jammer, practicebench, cloakset, mastcables });
