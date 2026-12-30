// A GOOD SHIP'S FURNITURE (docs/proposals/echelon-superyacht.md phase 4): what a yacht's rooms have that a flat's don't. A
// table laid for as many as it seats, a chart table lit from under its glass, a captain's desk, a glass-topped dressing
// island, a model in a case, a service lift, a wet bar for an open deck, a tender on its chocks, a rack of boards and
// cylinders, and a life raft in its canister. Pure: batches, no GL, on gl/room-kit.js.
//
// ⚠ NOTHING HERE KNOWS WHOSE SHIP IT IS. A row asks for a form with `flags.look` (room-layout.js FORMS, FORM_DIMS), and its
// words come from `look.label`. Everything is drawn off the piece's own size, so a longer table lays more places.
//
// ⚠ EVERY LAMP CALLS K.fit, or it lights nothing in a room with a mood (gl/room-bake.js), and is an ember with the
// room's lights off (K.lampOn).
//
// ⚠ A PIECE'S +x IS TO THE LEFT OF WHOEVER STANDS IN FRONT OF IT, so lettering goes on mirrored (`letters`).
import { MAT } from './ballpark-mesh.js';
import { legend } from '../../../../shared/legend-font.js';
import { glassLathe } from './lab-mesh.js';

const { GLOSS, METAL, SATIN, CLOTH, MATTE, LEATHER } = MAT;
// the codes the renderer reads for a light's own face (gl/room-mesh.js GLOW, LAMP)
const GLOW = 40, LAMP = 42;
const TAU = Math.PI * 2;
const BRASS = '#c9a24a', CHROME = '#c4ccd2', STEEL = '#9aa3aa', DARK = '#15171a', LINEN = '#ece6da', CREAM = '#efe6d2';
const EBONY = { t: 'roomOak', c: '#2b1b13' }, WALNUT = { t: 'roomOak', c: '#4a3020' }, TEAK = { t: 'roomOak', c: '#b98a58' };
const PALE = { t: 'roomMarble', c: '#efeae0' };

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// The helpers every form below draws with, off one piece's frame.
export function kitOf(K, F, p) {
  const { P, N, pbox, alongX, alongZ, alongY } = F, on = K.lampOn !== false;
  const lat = (x, z, prof, mat, k = 1, n = 16, surf = SATIN) => { const [u, v] = P(x, 0, z); K.lathe(u, v, prof, mat, k, n, surf); };
  // a bar between two points of the piece, `n` sides round
  const rod = (a, b, r, hex, k = 1, surf = METAL, n = 8) => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1, t = d.map((q) => q / l);
    const up = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], cross = (q, s) => [q[1] * s[2] - q[2] * s[1], q[2] * s[0] - q[0] * s[2], q[0] * s[1] - q[1] * s[0]];
    let e = cross(t, up); const m = Math.hypot(...e); e = e.map((q) => q / m);
    const w = cross(t, e), col = K.C(hex, k), at = (o, g) => P(...[0, 1, 2].map((i) => o[i] + (e[i] * Math.cos(g) + w[i] * Math.sin(g)) * r));
    for (let i = 0; i < n; i++) {
      const g0 = i / n * TAU, g1 = (i + 1) / n * TAU, gm = (g0 + g1) / 2;
      K.quad(K.solid, [at(a, g0), at(a, g1), at(b, g1), at(b, g0)], N(...[0, 1, 2].map((j) => e[j] * Math.cos(gm) + w[j] * Math.sin(gm))), col, surf);
    }
  };
  const tube = (pts, r, hex, k = 1, surf = METAL, n = 8) => { for (let i = 0; i + 1 < pts.length; i++) rod(pts[i], pts[i + 1], r, hex, k, surf, n); };
  // a face with its normal worked out and turned to look away from `from`
  const face = (ps, from, hex, k = 1, surf = SATIN) => {
    const s = [0, 1, 2].map((i) => ps[1][i] - ps[0][i]), q = [0, 1, 2].map((i) => ps[3][i] - ps[0][i]);
    let n = [s[1] * q[2] - s[2] * q[1], s[2] * q[0] - s[0] * q[2], s[0] * q[1] - s[1] * q[0]];
    const l = Math.hypot(...n) || 1; n = n.map((x) => x / l);
    const c = [0, 1, 2].map((i) => (ps[0][i] + ps[1][i] + ps[2][i] + ps[3][i]) / 4 - from[i]);
    if (n[0] * c[0] + n[1] * c[1] + n[2] * c[2] < 0) n = n.map((x) => -x);
    K.quad(K.solid, ps.map((x) => P(...x)), N(...n), K.C(hex, k), surf);
  };
  // a flat lit or painted shape lying on a top: four corners [x, z] at height y
  const flat = (ps, y, hex, k = 1, surf = MATTE, raw = false) => K.quad(K.solid, ps.map(([x, z]) => P(x, y, z)), N(0, 1, 0), K.C(hex, k), surf, null, raw, true);
  // a line drawn on a top, w wide, through points [x, z]
  const line = (pts, y, w, hex, k = 1, surf = MATTE, raw = false) => {
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], l = Math.hypot(bx - ax, bz - az) || 1, ox = -(bz - az) / l * w / 2, oz = (bx - ax) / l * w / 2;
      flat([[ax - ox, az - oz], [bx - ox, bz - oz], [bx + ox, bz + oz], [ax + ox, az + oz]], y, hex, k, surf, raw);
    }
  };
  const fit = (x, y, z, o) => { if (K.fit) K.fit(...P(x, y, z), o); };
  // words on the piece's front at depth z, reading left to right to whoever's in front of it
  const letters = (text, x, y, z, h, hex, k = 1, surf = MATTE) => legend({ plate: (ps, col) => K.quad(K.solid, ps.map(([a, b]) => P(x - a, b, z)), N(0, 0, 1), col, surf, null, true) }, String(text).toUpperCase(), 0, y, h, K.C(hex, k), 0, 0);
  const glass = (x, z, prof, n = 14) => glassLathe({ K, F, lat }, x, z, prof, n);
  return { K, F, p, P, N, pbox, lat, rod, tube, face, flat, line, fit, letters, glass, on, R: (...a) => K.rounded(...a), alongX, alongZ, alongY, r: rng(p.seed || 7), hw: p.w / 2, hd: p.d / 2, h: p.h };
}

// ── a table laid ─────────────────────────────────────────────────────────────────────────────────────────
// Places every 0.7 m or so down both sides and one at each end, and what stands down the middle. How many it lays is off
// its size, so a row's chairs go at `laidPlaces`.
export function laidPlaces(w, d) {
  const n = Math.max(1, Math.floor((w - 0.2) / 0.74)), pitch = (w - 0.3) / n, out = [];
  for (const s of [-1, 1]) for (let i = 0; i < n; i++) out.push({ x: -((n - 1) / 2) * pitch + i * pitch, z: s * d / 2, side: s, end: 0 });
  if (d >= 0.95) for (const s of [-1, 1]) out.push({ x: s * w / 2, z: 0, side: 0, end: s });
  return out;
}

function laid(c) {
  if (c.p.dress === 'mess') return mess(c);
  const { pbox, lat, hw, hd, h, p, K, F } = c, t = h - 0.05;
  // the top: ebony under lacquer with a brass line let in round it, on two drum pedestals in brass shoes
  pbox(-hw, hw, t, h, -hd, hd, '#2b1b13', 1, EBONY, GLOSS);
  pbox(-hw + 0.05, hw - 0.05, t - 0.05, t, -hd + 0.06, hd - 0.06, '#1a100b', 1, EBONY, SATIN);
  const e = 0.045;
  for (const [x0, x1, z0, z1] of [[-hw + e, hw - e, -hd + e, -hd + e + 0.007], [-hw + e, hw - e, hd - e - 0.007, hd - e], [-hw + e, -hw + e + 0.007, -hd + e, hd - e], [hw - e - 0.007, hw - e, -hd + e, hd - e]]) pbox(x0, x1, h, h + 0.0012, z0, z1, BRASS, 1.08, null, METAL);
  for (const x of p.w > 2.2 ? [-hw * 0.56, hw * 0.56] : [0]) {
    lat(x, 0, [[0, 0], [0.34, 0], [0.34, 0.03], [0.3, 0.05], [0, 0.05]], BRASS, 1, 32, METAL);
    lat(x, 0, [[0.27, 0.05], [0.2, 0.16], [0.17, 0.36], [0.2, 0.56], [0.3, t - 0.05]], '#22150e', 1, 28, GLOSS);
  }
  // a place: a brass charger, a plate, a folded napkin, the cutlery, a glass for wine and one for water
  for (const q of laidPlaces(p.w, p.d)) {
    const [ox, oz] = q.end ? [-q.end, 0] : [0, -q.side], [ax, az] = [-oz, ox];   // in from the edge, and along it to the sitter's right
    const at = (a, b) => [q.x + ox * b + ax * a, q.z + oz * b + az * a], y = h;
    const [cx, cz] = at(0, 0.2);
    lat(cx, cz, [[0, y], [0.15, y], [0.158, y + 0.006], [0.15, y + 0.008], [0, y + 0.008]], BRASS, 1.05, 24, METAL);
    lat(cx, cz, [[0, y + 0.008], [0.09, y + 0.008], [0.132, y + 0.02], [0.128, y + 0.023], [0.088, y + 0.013], [0, y + 0.013]], '#f4f1ea', 1.06, 24, GLOSS);
    lat(cx, cz, [[0.121, y + 0.0225], [0.126, y + 0.0232]], BRASS, 1.1, 24, METAL);
    const slab = (a, b, w, l, y0, y1, hex, surf, k = 1) => { const [mx, mz] = at(a, b), wx = Math.abs(ax) * w + Math.abs(ox) * l, wz = Math.abs(az) * w + Math.abs(oz) * l; pbox(mx - wx / 2, mx + wx / 2, y0, y1, mz - wz / 2, mz + wz / 2, hex, k, null, surf); };
    slab(0, 0.2, 0.06, 0.16, y + 0.015, y + 0.028, '#5a1620', CLOTH);
    slab(0, 0.2, 0.066, 0.022, y + 0.028, y + 0.033, BRASS, METAL, 1.08);
    for (const [a, l, w] of [[-0.18, 0.2, 0.018], [-0.212, 0.17, 0.016], [0.185, 0.215, 0.018], [0.218, 0.18, 0.018]]) slab(a, 0.19, w * 0.55, l, y, y + 0.004, CHROME, METAL, 1.12);
    const [gx, gz] = at(0.2, 0.37), [wx, wz] = at(0.115, 0.41);
    c.glass(gx, gz, [[0.032, y], [0.004, y + 0.006], [0.004, y + 0.09], [0.03, y + 0.115], [0.039, y + 0.155], [0.032, y + 0.215]]);
    c.glass(wx, wz, [[0.03, y], [0.034, y + 0.02], [0.037, y + 0.1]]);
  }
  // down the middle: a linen runner, low white flowers in black bowls, and candles in brass
  const mid = Math.max(0.4, p.w - 1.1) / 2;
  pbox(-mid, mid, h, h + 0.003, -0.13, 0.13, '#cfc6b4', 1, { t: 'roomWeave', c: '#cfc6b4' }, CLOTH);
  const bowls = p.w > 2.6 ? [-mid * 0.55, mid * 0.55] : [0], r = c.r;
  for (const x of bowls) {
    lat(x, 0, [[0, h + 0.003], [0.06, h + 0.003], [0.115, h + 0.055], [0.105, h + 0.055], [0, h + 0.04]], '#101012', 1, 20, GLOSS);
    for (let i = 0; i < 15; i++) {
      const a = r() * TAU, d = Math.sqrt(r()) * 0.1, fy = h + 0.075 + (0.1 - d) * 0.6 + r() * 0.02, [u, v] = F.P(x + Math.cos(a) * d, 0, Math.sin(a) * d);
      if (i % 3 === 2) K.ball(u, v, fy - 0.025, 0.026, '#3c5a3a', 1, 6, MATTE);
      else K.ball(u, v, fy, 0.024 + r() * 0.01, i % 2 ? '#f3efe6' : '#e6d8d2', 1.02, 8, MATTE);
    }
  }
  const sticks = bowls.length > 1 ? [-mid * 0.88, 0, mid * 0.88] : [-mid * 0.7, mid * 0.7];
  for (const x of sticks) for (const [dx, tall] of [[-0.05, 0.2], [0.05, 0.15]]) {
    lat(x + dx, 0, [[0, h + 0.003], [0.035, h + 0.003], [0.035, h + 0.01], [0.007, h + 0.018], [0.006, h + 0.07], [0.015, h + 0.078], [0, h + 0.08]], BRASS, 1.08, 14, METAL);
    lat(x + dx, 0, [[0.009, h + 0.078], [0.009, h + 0.08 + tall], [0, h + 0.082 + tall]], CREAM, 1.05, 10, MATTE);
    if (c.on) lat(x + dx, 0, [[0.002, h + 0.09 + tall], [0.007, h + 0.103 + tall], [0, h + 0.132 + tall]], '#ffd48a', 2.6, 8, LAMP);
  }
  for (const x of sticks) c.fit(x, h + 0.34, 0, { k: 0.2, r: 0.7, shape: 'globe', near: 0.35, tint: [1.35, 0.9, 0.5] });
}

// The crew's: a laminate top with a lip to stop a plate in a sea, on steel legs bolted to the deck, and a hand of cards
// nobody finished
function mess(c) {
  const { pbox, lat, rod, hw, hd, h, r } = c;
  pbox(-hw, hw, h - 0.03, h, -hd, hd, '#b9c2c4', 1, { t: 'roomLaminate', c: '#b9c2c4' }, SATIN);
  for (const [x0, x1, z0, z1] of [[-hw - 0.01, hw + 0.01, -hd - 0.01, -hd + 0.008], [-hw - 0.01, hw + 0.01, hd - 0.008, hd + 0.01], [-hw - 0.01, -hw + 0.008, -hd, hd], [hw - 0.008, hw + 0.01, -hd, hd]]) pbox(x0, x1, h - 0.035, h + 0.016, z0, z1, '#8a6a48', 1, TEAK, SATIN);
  for (const x of [-hw * 0.62, hw * 0.62]) {
    lat(x, 0, [[0, 0], [0.16, 0], [0.16, 0.012], [0.05, 0.02], [0.04, 0.06], [0.036, h - 0.05], [0.12, h - 0.03]], STEEL, 1, 16, METAL);
    for (let i = 0; i < 4; i++) { const a = i / 4 * TAU + 0.4; lat(x + Math.cos(a) * 0.125, Math.sin(a) * 0.125, [[0.011, 0.012], [0.011, 0.024], [0, 0.026]], '#5d656b', 1, 6, METAL); }
  }
  // four hands: three put down on their faces, one left fanned, the pack and what's in the pot between them
  const card = (x, z, a, up, y = h) => {
    const cs = Math.cos(a), sn = Math.sin(a), q = (w, l, dy, hex) => c.flat([[-w, -l], [w, -l], [w, l], [-w, l]].map(([i, j]) => [x + i * cs - j * sn, z + i * sn + j * cs]), y + dy, hex, 1.02);
    q(0.031, 0.044, 0.0022, '#f4f0e4'); if (!up) q(0.026, 0.039, 0.003, '#7a2230'); else { q(0.008, 0.01, 0.003, r() < 0.5 ? '#a8202c' : '#1c1c20'); }
  };
  for (const [hx, hz, up] of [[-hw * 0.5, -hd + 0.17, 0], [hw * 0.42, -hd + 0.18, 0], [-hw * 0.38, hd - 0.18, 1], [hw * 0.5, hd - 0.17, 0]]) for (let i = 0; i < 5; i++) card(hx + (i - 2) * (up ? 0.036 : 0.011), hz + Math.abs(i - 2) * 0.004, (i - 2) * (up ? 0.13 : 0.05), up, h + i * 0.0008);
  for (let i = 0; i < 4; i++) card(-0.06 + i * 0.075, 0.01, (r() - 0.5) * 0.2, 1);
  pbox(-0.27, -0.21, h, h + 0.02, -0.045, 0.045, '#efeadc', 1, null, MATTE);
  for (let i = 0; i < 9; i++) { const a = r() * TAU, d = r() * 0.07; lat(0.3 + Math.cos(a) * d, 0.03 + Math.sin(a) * d, [[0, h], [0.012, h], [0.012, h + 0.004], [0, h + 0.004]], i % 3 ? STEEL : '#b98a4a', 1.05, 10, METAL); }
  // mugs, one with something still in it, and the sauce
  for (const [x, z, hex] of [[-hw * 0.72, -0.06, '#e8e4d8'], [hw * 0.7, 0.1, '#3a5a78'], [hw * 0.16, hd - 0.13, '#c84a3a']]) {
    lat(x, z, [[0, h], [0.038, h], [0.041, h + 0.092], [0.035, h + 0.092], [0.033, h + 0.07], [0, h + 0.07]], hex, 1, 16, GLOSS);
    lat(x, z, [[0.033, h + 0.071], [0, h + 0.071]], '#2c1a10', 1, 14, GLOSS);
    c.tube([[x + 0.038, h + 0.075, z], [x + 0.066, h + 0.065, z], [x + 0.066, h + 0.035, z], [x + 0.038, h + 0.024, z]], 0.005, hex, 1, GLOSS, 6);
  }
  lat(-hw + 0.14, hd - 0.14, [[0, h], [0.028, h], [0.03, h + 0.11], [0.012, h + 0.15], [0.012, h + 0.18], [0, h + 0.182]], '#a8241c', 1, 14, GLOSS);
  lat(-hw + 0.22, hd - 0.12, [[0, h], [0.022, h], [0.022, h + 0.07], [0.015, h + 0.085], [0, h + 0.086]], '#e8e8e4', 1, 12, GLOSS);
  void rod;
}

// ── a chart table ────────────────────────────────────────────────────────────────────────────────────────
// Walnut, with shallow drawers for the paper charts, a brass fiddle round the top, and the top itself a lit chart: soundings,
// the land and the course laid off across it, with a pair of dividers walked along it
function charttable(c) {
  const { pbox, lat, rod, line, flat, hw, hd, h, on, r } = c, y = h + 0.0015, lit = on ? 1.5 : 1.0, surf = on ? GLOW : MATTE;
  pbox(-hw + 0.06, hw - 0.06, 0, 0.08, -hd + 0.06, hd - 0.06, '#0e0c0b', 1, null, SATIN);
  pbox(-hw + 0.02, hw - 0.02, 0.08, h - 0.05, -hd + 0.02, hd - 0.02, '#4a3020', 1, WALNUT, SATIN);
  const n = 5, dh = (h - 0.05 - 0.14) / n;
  for (const s of [-1, 1]) for (let i = 0; i < n; i++) {
    const y0 = 0.11 + i * dh, z0 = s < 0 ? -hd + 0.004 : hd - 0.02, z1 = s < 0 ? -hd + 0.02 : hd - 0.004;
    for (const [x0, x1] of [[-hw + 0.05, -0.012], [0.012, hw - 0.05]]) {
      pbox(x0, x1, y0, y0 + dh - 0.018, z0, z1, '#4a3020', 1.12, WALNUT, SATIN);
      const m = (x0 + x1) / 2, zf = s < 0 ? [z0 - 0.018, z0] : [z1, z1 + 0.018];
      pbox(m - 0.07, m + 0.07, y0 + dh * 0.4, y0 + dh * 0.4 + 0.022, zf[0], zf[1], BRASS, 1.06, null, METAL);
    }
  }
  pbox(-hw, hw, h - 0.05, h - 0.004, -hd, hd, '#3a2416', 1, WALNUT, SATIN);
  // the glass, and the sea under it
  const ix = hw - 0.075, iz = hd - 0.075;
  pbox(-ix, ix, h - 0.004, h, -iz, iz, '#071a26', 1, null, GLOSS);
  flat([[-ix, -iz], [ix, -iz], [ix, iz], [-ix, iz]], y, '#0c3a52', on ? 1.26 : 0.8, surf, on);
  for (let i = 1; i < 8; i++) { const x = -ix + i * ix / 4; line([[x, -iz], [x, iz]], y + 0.0006, 0.002, '#1f6a86', on ? 1.3 : 0.9, surf, on); }
  for (let i = 1; i < 5; i++) { const z = -iz + i * iz / 2.5; line([[-ix, z], [ix, z]], y + 0.0006, 0.002, '#1f6a86', on ? 1.3 : 0.9, surf, on); }
  // the land down one side in amber, and the soundings curling round it
  const coast = Array.from({ length: 13 }, (_, i) => [-ix + 0.16 + Math.sin(i * 1.7) * 0.06 + Math.sin(i * 0.6) * 0.1, -iz + i * iz / 6]);
  for (let i = 0; i < 12; i++) flat([[-ix, coast[i][1]], [Math.max(-ix, coast[i][0]), coast[i][1]], [Math.max(-ix, coast[i + 1][0]), coast[i + 1][1]], [-ix, coast[i + 1][1]]], y + 0.0012, '#a8803c', on ? 1.35 : 0.9, surf, on);
  for (const [o, hex] of [[0.05, '#6fc4de'], [0.13, '#4a9dbc'], [0.24, '#357f9e']]) line(coast.map(([x, z], i) => [Math.min(ix, x + o + Math.sin(i * 0.9 + o * 20) * 0.03), z]), y + 0.0018, 0.004, hex, lit, surf, on);
  for (const [x, z, q] of [[ix * 0.35, -iz * 0.35, 0.09], [ix * 0.72, iz * 0.45, 0.06]]) line(Array.from({ length: 13 }, (_, i) => { const a = i / 12 * TAU; return [x + Math.cos(a) * q * (1 + 0.2 * Math.sin(a * 3)), z + Math.sin(a) * q]; }), y + 0.0018, 0.004, '#6fc4de', lit, surf, on);
  // the course, leg by leg, a ring at each turn
  const legs = [[-ix * 0.35, iz * 0.72], [ix * 0.02, iz * 0.3], [ix * 0.1, -iz * 0.2], [ix * 0.62, -iz * 0.66]];
  line(legs, y + 0.0026, 0.007, '#ff7a4a', on ? 1.9 : 1, surf, on);
  for (const [x, z] of legs) line(Array.from({ length: 11 }, (_, i) => [x + Math.cos(i / 10 * TAU) * 0.022, z + Math.sin(i / 10 * TAU) * 0.022]), y + 0.0028, 0.005, '#ffd9b0', on ? 1.9 : 1, surf, on);
  // the brass fiddle on its little posts
  for (const [a, b] of [[[-hw + 0.03, -hd + 0.03], [hw - 0.03, -hd + 0.03]], [[-hw + 0.03, hd - 0.03], [hw - 0.03, hd - 0.03]], [[-hw + 0.03, -hd + 0.03], [-hw + 0.03, hd - 0.03]], [[hw - 0.03, -hd + 0.03], [hw - 0.03, hd - 0.03]]]) {
    rod([a[0], h + 0.045, a[1]], [b[0], h + 0.045, b[1]], 0.007, BRASS, 1.08);
    const m = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.22));
    for (let i = 0; i <= m; i++) lat(a[0] + (b[0] - a[0]) * i / m, a[1] + (b[1] - a[1]) * i / m, [[0.007, h - 0.004], [0.004, h + 0.02], [0.006, h + 0.04]], BRASS, 1.05, 8, METAL);
  }
  // dividers walked along the course, a parallel rule, and a pencil
  const [dx, dz] = legs[1], top = [dx + 0.05, h + 0.11, dz - 0.03];
  rod([dx, h + 0.004, dz], top, 0.0035, BRASS, 1.1); rod([dx + 0.09, h + 0.004, dz - 0.09], top, 0.0035, BRASS, 1.1);
  { const [u, v] = c.P(top[0], 0, top[2]); c.K.ball(u, v, top[1] + 0.004, 0.011, BRASS, 1.12, 10, METAL); }
  for (const o of [0, 0.055]) pbox(ix * 0.12, ix * 0.72, h + 0.003, h + 0.009, iz * 0.52 + o, iz * 0.52 + o + 0.034, '#1c1612', 1, null, GLOSS);
  for (const x of [ix * 0.26, ix * 0.58]) rod([x, h + 0.012, iz * 0.52 + 0.015], [x + 0.03, h + 0.012, iz * 0.52 + 0.075], 0.004, BRASS, 1.1);
  rod([-ix * 0.1, h + 0.006, -iz * 0.6], [ix * 0.08, h + 0.006, -iz * 0.72], 0.004, '#c8862a', 1, SATIN);
  // a lamp on a gooseneck at one corner, turned low over the glass
  const lx = -hw + 0.05, lz = hd - 0.05;
  lat(lx, lz, [[0, h - 0.004], [0.03, h - 0.004], [0.03, h + 0.02], [0.008, h + 0.03], [0, h + 0.03]], BRASS, 1.06, 14, METAL);
  const neck = Array.from({ length: 9 }, (_, i) => { const a = i / 8 * Math.PI * 0.62; return [lx + (1 - Math.cos(a)) * 0.17, h + 0.03 + Math.sin(a) * 0.3 + i * 0.008, lz - (1 - Math.cos(a)) * 0.12]; });
  c.tube(neck, 0.007, BRASS, 1.06);
  const tip = neck[8];
  lat(tip[0], tip[2], [[0.012, tip[1] + 0.02], [0.022, tip[1]], [0.05, tip[1] - 0.05], [0.046, tip[1] - 0.05]], '#1e2a24', 1, 16, GLOSS);
  lat(tip[0], tip[2], [[0.04, tip[1] - 0.046], [0, tip[1] - 0.046]], '#ffdca0', on ? 2.2 : 0.8, 14, on ? LAMP : MATTE);
  c.fit(tip[0], tip[1] - 0.08, tip[2], { k: 0.3, r: 0.6, shape: 'down', near: 0.3 });
  // and the sea's own light coming up off the glass
  c.fit(0, h + 0.12, 0, { k: 0.22, r: 0.8, shape: 'up', near: 0.3, tint: [0.45, 1.1, 1.45] });
  void r;
}

// ── a captain's desk ─────────────────────────────────────────────────────────────────────────────────────
// Two pedestals and a kneehole, the sitter behind it (its back, -z) and whoever's been sent for in front
function captains(c) {
  const { pbox, lat, rod, line, flat, hw, hd, h, on, p } = c, t = h - 0.045, ped = Math.min(0.5, hw * 0.52);
  const hide = { oxblood: '#4a1414', green: '#1d3a2c', black: '#17171a' }[p.dress] || '#1d3a2c';
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -hw + 0.04 : hw - 0.04 - ped, x1 = x0 + ped;
    pbox(x0 + 0.02, x1 - 0.02, 0, 0.07, -hd + 0.06, hd - 0.06, '#120c08', 1, null, SATIN);
    pbox(x0, x1, 0.07, t, -hd + 0.04, hd - 0.04, '#4a3020', 1, WALNUT, SATIN);
    // drawers to the sitter, raised panels to the front and the side
    for (let i = 0; i < 3; i++) {
      const y0 = 0.1 + i * (t - 0.13) / 3, y1 = y0 + (t - 0.13) / 3 - 0.02;
      pbox(x0 + 0.025, x1 - 0.025, y0, y1, -hd + 0.022, -hd + 0.04, '#4a3020', 1.12, WALNUT, SATIN);
      pbox((x0 + x1) / 2 - 0.05, (x0 + x1) / 2 + 0.05, (y0 + y1) / 2 - 0.007, (y0 + y1) / 2 + 0.007, -hd + 0.004, -hd + 0.022, BRASS, 1.1, null, METAL);
    }
    pbox(x0 + 0.06, x1 - 0.06, 0.16, t - 0.08, hd - 0.04, hd - 0.024, '#4a3020', 1.12, WALNUT, SATIN);
    const xs = s < 0 ? [x0 - 0.014, x0] : [x1, x1 + 0.014];
    pbox(xs[0], xs[1], 0.16, t - 0.08, -hd + 0.12, hd - 0.12, '#4a3020', 1.1, WALNUT, SATIN);
  }
  pbox(-hw + 0.04 + ped, hw - 0.04 - ped, 0.2, t, hd - 0.12, hd - 0.09, '#4a3020', 0.95, WALNUT, SATIN);
  pbox(-hw + 0.04 + ped, hw - 0.04 - ped, t - 0.1, t, -hd + 0.05, hd - 0.1, '#4a3020', 0.9, WALNUT, SATIN);
  // the top: a leather writing surface inside a tooled gold line, a brass edge, a low gallery round the front
  pbox(-hw, hw, t, h, -hd, hd, '#3e2618', 1, WALNUT, GLOSS);
  pbox(-hw - 0.004, hw + 0.004, t + 0.014, t + 0.026, -hd - 0.004, hd + 0.004, BRASS, 1.04, null, METAL);
  flat([[-hw + 0.1, -hd + 0.07], [hw - 0.1, -hd + 0.07], [hw - 0.1, hd - 0.13], [-hw + 0.1, hd - 0.13]], h + 0.001, hide, 1, LEATHER);
  line([[-hw + 0.13, -hd + 0.1], [hw - 0.13, -hd + 0.1], [hw - 0.13, hd - 0.16], [-hw + 0.13, hd - 0.16], [-hw + 0.13, -hd + 0.1]], h + 0.0018, 0.005, BRASS, 1.05, METAL);
  rod([-hw + 0.03, h + 0.06, hd - 0.03], [hw - 0.03, h + 0.06, hd - 0.03], 0.006, BRASS, 1.08);
  for (const s of [-1, 1]) rod([s * (hw - 0.03), h + 0.06, hd - 0.03], [s * (hw - 0.03), h + 0.06, 0], 0.006, BRASS, 1.08);
  for (let i = 0; i <= 8; i++) lat(-hw + 0.03 + i * (p.w - 0.06) / 8, hd - 0.03, [[0.006, h], [0.004, h + 0.03], [0.006, h + 0.058]], BRASS, 1.05, 8, METAL);
  // on it: the blotter with a letter half written, a pen, a stack of folders under a brass weight, two glasses and a
  // decanter on a tray, a slim screen turned to the sitter
  pbox(-0.27, 0.27, h + 0.002, h + 0.008, -hd + 0.11, -hd + 0.46, '#14100e', 1, null, LEATHER);
  pbox(-0.1, 0.11, h + 0.008, h + 0.01, -hd + 0.14, -hd + 0.42, '#f1ebdc', 1.02, null, MATTE);
  for (let i = 0; i < 6; i++) pbox(-0.075, 0.08 - (i % 3) * 0.03, h + 0.0101, h + 0.0108, -hd + 0.36 - i * 0.03, -hd + 0.363 - i * 0.03, '#2c2a36', 0.95, null, MATTE);
  rod([0.13, h + 0.016, -hd + 0.2], [0.17, h + 0.016, -hd + 0.33], 0.0055, '#101014', 1, GLOSS);
  for (const [i, hex] of [[0, '#6b5a40'], [1, '#8a2a26'], [2, '#d8cdb4']]) pbox(-hw + 0.2 + i * 0.012, -hw + 0.44 + i * 0.008, h + 0.002 + i * 0.012, h + 0.014 + i * 0.012, 0.0 - i * 0.01, 0.31 - i * 0.006, hex, 1, null, MATTE);
  lat(-hw + 0.33, 0.14, [[0, h + 0.038], [0.035, h + 0.038], [0.03, h + 0.055], [0.01, h + 0.065], [0.014, h + 0.082], [0, h + 0.09]], BRASS, 1.1, 14, METAL);
  lat(hw - 0.36, 0.2, [[0, h + 0.002], [0.15, h + 0.002], [0.155, h + 0.012], [0.148, h + 0.012], [0.142, h + 0.006], [0, h + 0.006]], CHROME, 1.04, 24, METAL);
  lat(hw - 0.41, 0.22, [[0, h + 0.006], [0.046, h + 0.006], [0.05, h + 0.05], [0.04, h + 0.11], [0, h + 0.11]], '#8a4a14', 1.1, 14, GLOSS);
  c.glass(hw - 0.41, 0.22, [[0.05, h + 0.006], [0.055, h + 0.06], [0.044, h + 0.12], [0.015, h + 0.15], [0.017, h + 0.18], [0, h + 0.2]]);
  for (const z of [0.13, 0.25]) c.glass(hw - 0.29, z, [[0.03, h + 0.006], [0.034, h + 0.08]]);
  // the lamp: a brass foot and arm, a green glass shade lit underneath
  const lx = hw - 0.4, lz = -hd + 0.24;
  c.R(...c.alongX(), lx - 0.1, lx + 0.1, lz - 0.065, lz + 0.065, h, h + 0.03, 0.016, BRASS, 1.06, METAL);
  rod([lx, h + 0.03, lz], [lx, h + 0.31, lz], 0.009, BRASS, 1.08);
  c.R(...c.alongX(), lx - 0.17, lx + 0.17, lz - 0.075, lz + 0.075, h + 0.31, h + 0.38, 0.034, '#1c5a3c', on ? 1.2 : 0.95, GLOSS);
  c.K.quad(c.K.solid, [[-0.15, -0.055], [0.15, -0.055], [0.15, 0.055], [-0.15, 0.055]].map(([x, z]) => c.P(lx + x, h + 0.309, lz + z)), c.N(0, -1, 0), c.K.C('#fff0c8', on ? 2.2 : 0.8), on ? LAMP : MATTE, null, true);
  c.fit(lx, h + 0.27, lz, { k: 0.42, r: 0.7, shape: 'down', near: 0.3 });
  c.fit(lx, h + 0.42, lz, { k: 0.1, r: 0.6, shape: 'up', near: 0.3, tint: [0.7, 1.15, 0.85] });
}

// ── a dressing island ────────────────────────────────────────────────────────────────────────────────────
// Drawers to waist height under a glass top, and in the top, on black velvet under a line of light, watches and rings
function island(c) {
  const { pbox, lat, hw, hd, h, on, p, r } = c, tray = h - 0.1, wood = { t: 'roomOak', c: '#3a2618' };
  pbox(-hw + 0.05, hw - 0.05, 0, 0.09, -hd + 0.05, hd - 0.05, '#0c0a09', 1, null, SATIN);
  pbox(-hw, hw, 0.09, tray, -hd, hd - 0.02, '#3a2618', 1, wood, SATIN);
  const cols = Math.max(2, Math.round(p.w / 0.6)), cw = p.w / cols;
  for (let i = 0; i < cols; i++) for (let j = 0; j < 3; j++) {
    const x0 = -hw + i * cw + 0.012, y0 = 0.105 + j * (tray - 0.12) / 3, y1 = y0 + (tray - 0.12) / 3 - 0.012;
    pbox(x0, x0 + cw - 0.024, y0, y1, hd - 0.02, hd, '#3a2618', 1.14, wood, SATIN);
    pbox(x0 + 0.03, x0 + cw - 0.054, y1 - 0.018, y1 - 0.01, hd, hd + 0.012, BRASS, 1.08, null, METAL);
  }
  // the case: velvet, a brass frame, the glass
  pbox(-hw, hw, tray, tray + 0.012, -hd, hd, '#0e0c10', 1, null, CLOTH);
  for (const [x0, x1, z0, z1] of [[-hw, hw, -hd, -hd + 0.02], [-hw, hw, hd - 0.02, hd], [-hw, -hw + 0.02, -hd, hd], [hw - 0.02, hw, -hd, hd]]) {
    pbox(x0, x1, tray, h - 0.008, z0, z1, '#3a2618', 1, wood, SATIN); pbox(x0, x1, h - 0.008, h, z0, z1, BRASS, 1.06, null, METAL);
  }
  for (const s of [-1, 1]) pbox(-hw + 0.03, hw - 0.03, h - 0.022, h - 0.014, s < 0 ? -hd + 0.021 : hd - 0.029, s < 0 ? -hd + 0.029 : hd - 0.021, '#fff0d0', on ? 2 : 0.7, null, on ? GLOW : MATTE);
  c.K.quad(c.K.glass, [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, z]) => c.P(x, h - 0.002, z)), c.N(0, 1, 0), [0.8, 0.86, 0.9], GLOSS, null, true);
  // rows of watches on their cushions, then rings, links and two pairs of dark glasses
  const y = tray + 0.012, n = Math.max(4, Math.floor((p.w - 0.5) / 0.13));
  for (let i = 0; i < n; i++) for (const z of [-hd * 0.42, hd * 0.12]) {
    const x = -hw + 0.12 + i * 0.13, face = ['#f2ede0', '#1a2a44', '#15161a', '#2c4a3a', '#c8b890'][Math.floor(r() * 5)], gold = r() < 0.45 ? BRASS : CHROME;
    pbox(x - 0.026, x + 0.026, y, y + 0.022, z - 0.036, z + 0.036, '#2a2430', 1, null, CLOTH);
    pbox(x - 0.012, x + 0.012, y + 0.022, y + 0.027, z - 0.04, z + 0.04, r() < 0.5 ? '#3a2014' : gold, 1, null, r() < 0.5 ? LEATHER : METAL);
    lat(x, z, [[0, y + 0.026], [0.02, y + 0.026], [0.021, y + 0.034], [0.0175, y + 0.036]], gold, 1.12, 14, METAL);
    lat(x, z, [[0.0175, y + 0.0355], [0, y + 0.0355]], face, 1.05, 14, GLOSS);
  }
  const gx = -hw + 0.12 + n * 0.13 + 0.04;
  for (const z of [-hd * 0.42, hd * 0.12]) { for (const s of [-1, 1]) lat(gx + 0.04 + s * 0.034, z, [[0, y + 0.004], [0.028, y + 0.004], [0.03, y + 0.012], [0, y + 0.014]], '#101014', 1, 14, GLOSS); pbox(gx + 0.03, gx + 0.05, y + 0.008, y + 0.012, z - 0.004, z + 0.004, BRASS, 1.1, null, METAL); }
  c.fit(0, h + 0.05, 0, { k: 0.24, r: 0.7, shape: 'up', near: 0.3 });
}

// ── a model ship in a case ───────────────────────────────────────────────────────────────────────────────
// A two-masted schooner under all plain sail, on a walnut stand with a brass plate, her case edged in brass
function shipmodel(c) {
  const { pbox, rod, face, hw, hd, h, on, p } = c, base = Math.min(0.86, h * 0.56), y0 = base + 0.1, H = h - y0 - 0.06;
  pbox(-hw + 0.04, hw - 0.04, 0, 0.07, -hd + 0.04, hd - 0.04, '#120c08', 1, null, SATIN);
  pbox(-hw + 0.02, hw - 0.02, 0.07, base - 0.03, -hd + 0.02, hd - 0.02, '#4a3020', 1, WALNUT, SATIN);
  for (const [x0, x1] of [[-hw + 0.08, -0.03], [0.03, hw - 0.08]]) { pbox(x0, x1, 0.14, base - 0.1, hd - 0.02, hd - 0.008, '#4a3020', 1.14, WALNUT, SATIN); pbox(x0 + 0.05, x1 - 0.05, 0.19, base - 0.15, hd - 0.008, hd - 0.002, '#4a3020', 1.2, WALNUT, SATIN); }
  pbox(-hw, hw, base - 0.03, base, -hd, hd, '#3e2618', 1, WALNUT, GLOSS);
  // the case: brass at every edge, glass between
  for (const x of [-hw + 0.02, hw - 0.02]) for (const z of [-hd + 0.02, hd - 0.02]) rod([x, base, z], [x, h, z], 0.008, BRASS, 1.06, METAL, 6);
  for (const y of [base + 0.006, h - 0.006]) { for (const z of [-hd + 0.02, hd - 0.02]) rod([-hw + 0.02, y, z], [hw - 0.02, y, z], 0.008, BRASS, 1.06, METAL, 6); for (const x of [-hw + 0.02, hw - 0.02]) rod([x, y, -hd + 0.02], [x, y, hd - 0.02], 0.008, BRASS, 1.06, METAL, 6); }
  const pane = (ps, n) => c.K.quad(c.K.glass, ps.map((q) => c.P(...q)), c.N(...n), [0.8, 0.86, 0.9], GLOSS, null, true), ex = hw - 0.02, ez = hd - 0.02;
  pane([[-ex, base, ez], [ex, base, ez], [ex, h, ez], [-ex, h, ez]], [0, 0, 1]); pane([[ex, base, -ez], [-ex, base, -ez], [-ex, h, -ez], [ex, h, -ez]], [0, 0, -1]);
  pane([[-ex, base, -ez], [-ex, base, ez], [-ex, h, ez], [-ex, h, -ez]], [-1, 0, 0]); pane([[ex, base, ez], [ex, base, -ez], [ex, h, -ez], [ex, h, ez]], [1, 0, 0]);
  // the hull, lofted from her stem (+x) to her transom: black over red, a white line, a teak deck
  const L = p.w - 0.34, x = (t) => -L / 2 + 0.03 + t * L * 0.86, S = [[0, 0.62, 0.55], [0.15, 0.85, 0.75], [0.4, 1, 1], [0.65, 0.92, 0.95], [0.85, 0.55, 0.72], [1, 0.03, 0.2]];
  const B = Math.min(0.085, hd * 0.42), D = 0.1, sheer = (t) => y0 + D * (1 + 0.35 * (t - 0.4) ** 2 * 2.4);
  const sec = ([t, b, d]) => { const top = sheer(t); return [[x(t), top, b * B], [x(t), y0 + D * 0.5, b * B * 0.94], [x(t), y0 + D * (1 - d) * 0.7, b * B * 0.4], [x(t), y0 + D * (1 - d) * 0.5 - 0.012, 0]]; };
  for (let i = 0; i + 1 < S.length; i++) { const a = sec(S[i]), b = sec(S[i + 1]), mid = [(a[0][0] + b[0][0]) / 2, y0 + D * 0.7, 0]; for (let j = 0; j < 3; j++) for (const s of [-1, 1]) { const m = (q) => [q[0], q[1], q[2] * s]; face([m(a[j]), m(b[j]), m(b[j + 1]), m(a[j + 1])], mid, j ? '#5e1a18' : '#16181c', 1, GLOSS); }
    c.K.quad(c.K.solid, [[a[0][0], a[0][1] - 0.006, -a[0][2]], [b[0][0], b[0][1] - 0.006, -b[0][2]], [b[0][0], b[0][1] - 0.006, b[0][2]], [a[0][0], a[0][1] - 0.006, a[0][2]]].map((q) => c.P(...q)), c.N(0, 1, 0), c.K.C('#b98a58', 1), SATIN);
    for (const s of [-1, 1]) rod([a[0][0], a[0][1], a[0][2] * s], [b[0][0], b[0][1], b[0][2] * s], 0.0035, '#e8e0cc', 1, SATIN, 5); }
  // two masts, the bowsprit, gaffs and booms, and the sails with a little belly in them
  const sail = (ps) => { const m = [0, 1, 2].map((i) => ps.reduce((q, v) => q + v[i], 0) / 4 + (i === 2 ? 0.022 : 0)); for (let i = 0; i < 4; i++) { const a = ps[i], b = ps[(i + 1) % 4]; c.K.quad(c.K.solid, [a, b, m, m].map((q) => c.P(...q)), c.N(0, 0.15, 0.99), c.K.C('#efe6d0', 1.04), CLOTH); } };
  const mx = [x(0.3), x(0.62)], my = [y0 + D + H * 0.86, y0 + D + H * 0.78], deck = y0 + D;
  mx.forEach((m, i) => { rod([m, deck, 0], [m - 0.012, my[i], 0], 0.0045, '#a87a48', 1, SATIN, 6); rod([m, deck + 0.045, 0], [m - L * 0.25, deck + 0.05, 0], 0.003, '#a87a48', 1, SATIN, 5); rod([m, my[i] - H * 0.2, 0], [m - L * 0.19, my[i] - H * 0.08, 0], 0.003, '#a87a48', 1, SATIN, 5);
    sail([[m - 0.006, deck + 0.05, 0], [m - L * 0.24, deck + 0.055, 0], [m - L * 0.185, my[i] - H * 0.09, 0], [m - 0.01, my[i] - H * 0.2, 0]]); });
  const nose = [x(1) + L * 0.12, sheer(1) + 0.03, 0];
  rod([x(0.94), sheer(0.94), 0], nose, 0.004, '#a87a48', 1, SATIN, 6);
  for (const [f, t] of [[1, 0.92], [0.72, 0.72]]) { const foot = [x(0.98) + (nose[0] - x(0.98)) * f, nose[1] - 0.006 * (1 - f), 0]; sail([foot, [mx[1] + 0.03, deck + 0.05, 0], [mx[1] + 0.006, deck + (my[1] - deck) * t, 0], [mx[1] + 0.012, deck + (my[1] - deck) * t, 0]]); }
  for (const m of mx) for (const s of [-1, 1]) for (const o of [-0.025, 0.025]) rod([m + o, sheer(0.45), s * B * 0.95], [m - 0.01, deck + H * 0.68, 0], 0.0011, '#2a2218', 1, MATTE, 3);
  for (const t of [0.25, 0.7]) { pbox(x(t) - 0.01, x(t) + 0.01, base, y0 + D * 0.35, -0.035, 0.035, '#3e2618', 1, WALNUT, SATIN); }
  // the plate, and the light in the lid
  pbox(-0.13, 0.13, base - 0.026, base - 0.004, hd, hd + 0.004, BRASS, 1.08, null, METAL);
  if (p.label) c.letters(p.label, 0, base - 0.015, hd + 0.005, 0.011, '#1c140c');
  pbox(-ex + 0.04, ex - 0.04, h - 0.022, h - 0.014, -0.012, 0.012, '#fff0d0', on ? 2 : 0.7, null, on ? GLOW : MATTE);
  c.fit(0, h + 0.03, 0, { k: 0.14, r: 0.6, shape: 'globe', near: 0.5 });
}

// ── a service lift ───────────────────────────────────────────────────────────────────────────────────────
// A dumbwaiter's hatch: a cabinet the height of a door, the car behind a steel shutter at worktop height, a call plate
// with which floor it's on. `look.dress: 'walnut'` faces it for a room people eat in
function dumbwaiter(c) {
  const { pbox, hw, hd, h, on, p } = c, fine = p.dress === 'walnut', body = fine ? WALNUT : { t: 'roomBrushed', c: '#b8c0c4' }, surf = fine ? SATIN : METAL, hex = fine ? '#4a3020' : '#b8c0c4', trim = fine ? BRASS : '#6a7378';
  const y0 = 0.88, y1 = 1.52, ox = hw - 0.09, z = hd;
  pbox(-hw, hw, 0, y0, -hd, hd - 0.02, hex, 1, body, surf); pbox(-hw, hw, y1, h, -hd, hd - 0.02, hex, 1, body, surf);
  for (const s of [-1, 1]) pbox(s < 0 ? -hw : ox, s < 0 ? -ox : hw, y0, y1, -hd, hd - 0.02, hex, 1, body, surf);
  for (const [a, b] of [[0.1, y0 - 0.08], [y1 + 0.2, h - 0.07]]) { pbox(-hw + 0.05, hw - 0.05, a, b, hd - 0.02, hd - 0.006, hex, 1.1, body, surf); }
  pbox(-hw - 0.01, hw + 0.01, h - 0.03, h, -hd, hd, hex, 0.9, body, surf);
  // the shaft and the car in it: steel, lit from its roof, a tray with a cloche left on it
  pbox(-ox, ox, y0 - 0.002, y0 + 0.006, -hd + 0.03, hd - 0.02, '#c8d0d4', 1, { t: 'roomBrushed', c: '#c8d0d4' }, METAL);
  pbox(-ox, ox, y0, y1, -hd + 0.03, -hd + 0.04, '#8e979c', 1, { t: 'roomBrushed', c: '#9aa3a8' }, METAL);
  for (const s of [-1, 1]) pbox(s < 0 ? -ox : ox - 0.008, s < 0 ? -ox + 0.008 : ox, y0, y1, -hd + 0.03, hd - 0.03, '#8e979c', 1, { t: 'roomBrushed', c: '#9aa3a8' }, METAL);
  pbox(-ox + 0.04, ox - 0.04, y1 - 0.02, y1 - 0.012, -hd + 0.12, hd - 0.12, '#fff0d4', on ? 2 : 0.7, null, on ? GLOW : MATTE);
  c.lat(0, 0, [[0, y0 + 0.008], [0.2, y0 + 0.008], [0.206, y0 + 0.018], [0, y0 + 0.014]], CHROME, 1.06, 26, METAL);
  c.lat(0, 0, [[0.15, y0 + 0.018], [0.152, y0 + 0.05], [0.12, y0 + 0.11], [0.05, y0 + 0.145], [0.012, y0 + 0.15], [0.01, y0 + 0.165], [0.018, y0 + 0.18], [0, y0 + 0.19]], CHROME, 1.12, 24, METAL);
  c.fit(0, y0 + 0.4, hd + 0.05, { k: 0.12, r: 0.5, shape: 'globe', near: 0.4 });
  // the frame, and the shutter run up out of the way behind its head
  for (const [a, b, q0, q1] of [[-ox - 0.022, ox + 0.022, y1, y1 + 0.022], [-ox - 0.022, ox + 0.022, y0 - 0.022, y0], [-ox - 0.022, -ox, y0, y1], [ox, ox + 0.022, y0, y1]]) pbox(a, b, q0, q1, hd - 0.022, hd + 0.004, trim, 1.06, null, METAL);
  pbox(-ox, ox, y1 - 0.13, y1, hd - 0.035, hd - 0.027, '#aab4b8', 1, { t: 'roomBrushed', c: '#aab4b8' }, METAL);
  pbox(-0.08, 0.08, y1 - 0.11, y1 - 0.095, hd - 0.027, hd - 0.012, trim, 1.1, null, METAL);
  // the call plate beside it, two buttons and the floor it's stopped at
  const cx = -ox * 0.05, cy = y1 + 0.11;
  pbox(cx - 0.17, cx + 0.17, cy - 0.05, cy + 0.05, z - 0.012, z + 0.002, '#14171a', 1, null, GLOSS);
  for (const [i, lit] of [[0, 1], [1, 0]]) { const bx = cx - 0.13 + i * 0.07; pbox(bx - 0.022, bx + 0.022, cy - 0.022, cy + 0.022, z + 0.002, z + 0.008, lit ? '#ffb050' : '#3a4046', lit && on ? 1.7 : 1, null, lit && on ? GLOW : METAL); }
  c.letters(p.tag || 'LIFT', cx + 0.06, cy, z + 0.004, 0.032, '#ffb050', on ? 1.8 : 1, on ? GLOW : MATTE);
  if (p.label) c.letters(p.label, 0, y0 - 0.055, z + 0.0005, 0.03, fine ? BRASS : '#2a3034', 1.1);
}

// ── a wet bar ────────────────────────────────────────────────────────────────────────────────────────────
// For an open deck: teak slats in front under a pale stone top that comes down both ends, a line of light under the lip,
// an ice well with the bottles in it, a sink, glasses upside down on a rail, limes
function wetbar(c) {
  const { pbox, lat, rod, hw, hd, h, on, p, r, K } = c, t = h - 0.05;
  pbox(-hw + 0.09, hw - 0.09, 0, 0.09, -hd + 0.06, hd - 0.16, '#101214', 1, null, SATIN);
  pbox(-hw + 0.07, hw - 0.07, 0.09, t, -hd + 0.05, hd - 0.12, '#7a5636', 0.8, TEAK, SATIN);
  const n = Math.round((t - 0.12) / 0.075);
  for (let i = 0; i < n; i++) { const y = 0.12 + i * (t - 0.12) / n; pbox(-hw + 0.07, hw - 0.07, y, y + (t - 0.12) / n - 0.014, hd - 0.12, hd - 0.095, '#b98a58', 1, TEAK, SATIN); }
  for (const s of [-1, 1]) pbox(s < 0 ? -hw : hw - 0.07, s < 0 ? -hw + 0.07 : hw, 0, t, -hd, hd, '#efeae0', 1, PALE, GLOSS);
  // the top, with the well and the sink let into it toward whoever's serving
  const wx = [-hw + 0.25, -hw + 0.95], sx = [hw - 0.62, hw - 0.24], wz = [-hd + 0.1, -hd + 0.42];
  pbox(-hw, hw, t, h, wz[1], hd, '#efeae0', 1.02, PALE, GLOSS); pbox(-hw, hw, t, h, -hd, wz[0], '#efeae0', 1.02, PALE, GLOSS);
  for (const [a, b] of [[-hw, wx[0]], [wx[1], sx[0]], [sx[1], hw]]) pbox(a, b, t, h, wz[0], wz[1], '#efeae0', 1.02, PALE, GLOSS);
  for (const [[a, b], dp, hex] of [[wx, 0.2, '#aeb6ba'], [sx, 0.16, '#c0c8cc']]) {
    pbox(a, b, h - dp, h - dp + 0.01, wz[0], wz[1], hex, 1, null, METAL);
    for (const [x0, x1, z0, z1] of [[a, b, wz[0], wz[0] + 0.006], [a, b, wz[1] - 0.006, wz[1]], [a, a + 0.006, wz[0], wz[1]], [b - 0.006, b, wz[0], wz[1]]]) pbox(x0, x1, h - dp, h + 0.004, z0, z1, hex, 1.05, null, METAL);
  }
  // ice, and the necks standing out of it
  for (let i = 0; i < 46; i++) { const x = wx[0] + 0.03 + r() * (wx[1] - wx[0] - 0.06), z = wz[0] + 0.03 + r() * 0.26, y = h - 0.09 + r() * 0.05, s = 0.014 + r() * 0.008; pbox(x - s, x + s, y - s, y + s, z - s, z + s, '#e4f2f8', 1.12, null, GLOSS); }
  for (const [i, hex] of ['#1c3a24', '#d8c890', '#1c3a24', '#8a2430', '#c8d8dc'].entries()) {
    const x = wx[0] + 0.1 + i * 0.125, z = wz[0] + 0.1 + (i % 2) * 0.12;
    lat(x, z, [[0.036, h - 0.12], [0.036, h + 0.02], [0.014, h + 0.09], [0.0135, h + 0.16], [0, h + 0.162]], hex, 1, 12, GLOSS);
    lat(x, z, [[0.0145, h + 0.11], [0.016, h + 0.165], [0, h + 0.168]], i % 2 ? '#202024' : BRASS, 1.08, 10, METAL);
  }
  // the tap, the limes, a stack of napkins and the glasses
  const tx = (sx[0] + sx[1]) / 2;
  c.tube([[tx, h, wz[1] + 0.03], [tx, h + 0.24, wz[1] + 0.03], [tx, h + 0.29, wz[1] - 0.02], [tx, h + 0.29, wz[1] - 0.1], [tx, h + 0.25, wz[1] - 0.13]], 0.011, CHROME, 1.08);
  lat(0.1, -0.02, [[0, h], [0.05, h], [0.1, h + 0.05], [0.094, h + 0.052], [0.045, h + 0.01], [0, h + 0.01]], '#1a1c20', 1, 18, GLOSS);
  for (let i = 0; i < 7; i++) { const a = i / 6 * TAU, d = i < 6 ? 0.052 : 0, [u, v] = c.P(0.1 + Math.cos(a) * d, 0, -0.02 + Math.sin(a) * d); K.ball(u, v, h + (i < 6 ? 0.045 : 0.078), 0.026, i % 3 ? '#7aa838' : '#d8b830', 1, 8, SATIN); }
  for (let i = 0; i < 6; i++) c.glass(-0.3 + (i % 3) * 0.085, 0.02 + Math.floor(i / 3) * 0.09, [[0.036, h], [0.032, h + 0.1], [0, h + 0.102]], 12);
  // the light under the lip, and the glass-fronted fridge behind
  pbox(-hw + 0.08, hw - 0.08, t - 0.02, t - 0.004, hd - 0.092, hd - 0.07, '#8fe8f0', on ? 1.9 : 0.8, null, on ? GLOW : MATTE);
  for (const x of [-hw * 0.5, hw * 0.5]) c.fit(x, t - 0.1, hd + 0.06, { k: 0.3, r: 0.6, shape: 'down', near: 0.3, tint: [0.62, 1.15, 1.25] });
  pbox(-0.32, 0.32, 0.12, t - 0.06, -hd + 0.036, -hd + 0.05, '#a8dce8', on ? 1.35 : 0.8, null, on ? GLOW : MATTE);
  for (let i = 0; i < 12; i++) { const x = -0.27 + (i % 6) * 0.108, y = i < 6 ? 0.14 : 0.5; pbox(x - 0.028, x + 0.028, y, y + 0.24, -hd + 0.03, -hd + 0.036, ['#2a4a30', '#8a5a20', '#3a3a40'][i % 3], 1, null, GLOSS); }
  for (const x of [-0.33, 0, 0.33]) pbox(x - 0.012, x + 0.012, 0.1, t - 0.04, -hd + 0.02, -hd + 0.04, CHROME, 1, null, METAL);
  rod([-hw + 0.12, 0.2, hd - 0.02], [hw - 0.12, 0.2, hd - 0.02], 0.016, CHROME, 1.08);
  for (const x of [-hw + 0.3, 0, hw - 0.3]) rod([x, 0.2, hd - 0.02], [x, 0.2, hd - 0.1], 0.01, CHROME, 1.05);
  void p;
}

// ── a tender ─────────────────────────────────────────────────────────────────────────────────────────────
// A jet tender on her launching cradle, her bow out of the piece's front: a black hull, grey tubes, a teak sole, a helm to
// one side with a wheel and a screen, a bench across and a sun pad over the engine. Sized off the boats of that kind (3.9 by
// 1.75 m), so a row that says otherwise stretches her
function tender(c) {
  const { pbox, rod, tube, face, hw, hd, on } = c, L = c.p.d - 0.24, z = (t) => -hd + 0.12 + t * L, k = c.p.w / 1.75, up = c.h / 1.3, Y = (y) => y * up;
  const S = [[0, 0.6, 0.34, 0.52], [0.25, 0.63, 0.33, 0.51], [0.5, 0.62, 0.33, 0.52], [0.7, 0.55, 0.37, 0.56], [0.84, 0.42, 0.45, 0.63], [0.94, 0.23, 0.56, 0.71], [1, 0.05, 0.68, 0.78]];
  // the cradle: two rails to the water, a beam and a padded chock at each end, straps down to the deck
  for (const s of [-1, 1]) pbox(s * 0.42 * k - 0.05, s * 0.42 * k + 0.05, 0, 0.07, -hd, hd, STEEL, 1, { t: 'roomBrushed', c: '#a8b0b4' }, METAL);
  for (const t of [0.18, 0.66]) {
    pbox(-0.62 * k, 0.62 * k, 0.07, 0.14, z(t) - 0.05, z(t) + 0.05, '#3a4046', 1, null, METAL);
    for (const s of [-1, 1]) {
      face([[s * 0.12 * k, 0.14, z(t) - 0.06], [s * 0.12 * k, 0.14, z(t) + 0.06], [s * 0.56 * k, Y(0.44), z(t) + 0.06], [s * 0.56 * k, Y(0.44), z(t) - 0.06]], [0, 0, z(t)], '#1c1e22', 1, MATTE);
      rod([s * 0.56 * k, 0.12, z(t)], [s * 0.56 * k, Y(0.44), z(t)], 0.022, '#3a4046');
      rod([s * 0.8 * k, Y(0.84), z(t)], [s * 0.72 * k, 0.03, z(t)], 0.012, '#d8782a', 1, CLOTH, 5);
      pbox(s * 0.72 * k - 0.03, s * 0.72 * k + 0.03, 0, 0.03, z(t) - 0.03, z(t) + 0.03, CHROME, 1, null, METAL);
    }
  }
  // the hull: keel to chine to gunwale, station by station, and her transom with the jet let into it
  const pt = ([t, b, kl, ch]) => [[0, Y(kl), z(t)], [b * k, Y(ch), z(t)], [Math.min(b + 0.1, b * 1.18) * k, Y(0.8 + t * t * 0.08), z(t)]];
  for (let i = 0; i + 1 < S.length; i++) {
    const a = pt(S[i]), b = pt(S[i + 1]);
    for (let j = 0; j < 2; j++) for (const s of [-1, 1]) { const m = (q) => [q[0] * s, q[1], q[2]]; face([m(a[j]), m(b[j]), m(b[j + 1]), m(a[j + 1])], [0, Y(0.75), (a[0][2] + b[0][2]) / 2], j ? '#111318' : '#0c0e12', 1, GLOSS); }
  }
  const T = pt(S[0]);
  for (const s of [-1, 1]) face([T[0], [T[1][0] * s, T[1][1], T[1][2]], [T[2][0] * s, T[2][1], T[2][2]], [0, T[2][1], T[2][2]]], [0, 0.6, 0], '#15181d', 1, GLOSS);
  rod([0, Y(0.47), -hd + 0.02], [0, Y(0.47), z(0) + 0.02], 0.085, '#6d767c', 1, METAL, 14); rod([0, Y(0.47), -hd + 0.018], [0, Y(0.47), -hd + 0.03], 0.06, '#08090b', 1, MATTE, 14);
  // the sole, in teak, and a coaming inside the tubes
  for (let i = 0; i + 1 < 5; i++) { const a = S[i], b = S[i + 1]; c.K.quad(c.K.TB('roomOak'), [[-a[1] * k, Y(0.6), z(a[0])], [b[1] * -k, Y(0.6), z(b[0])], [b[1] * k, Y(0.6), z(b[0])], [a[1] * k, Y(0.6), z(a[0])]].map((q) => c.P(...q)), c.N(0, 1, 0), c.K.C('#b98a58', 1), SATIN, [[0, z(a[0])], [0, z(b[0])], [1.1, z(b[0])], [1.1, z(a[0])]]); }
  // the tubes, round from one quarter to the other, their seams and the rubbing strake along them
  const gun = (s) => S.map(([t, b]) => [Math.min(b + 0.13, b * 1.2 + 0.03) * k * s, Y(0.84 + t * t * 0.1), z(t) + (t > 0.9 ? 0.02 : 0)]), R0 = 0.17 * k;
  for (const s of [-1, 1]) {
    const g = gun(s); tube(g, R0, '#343a42', 1, SATIN, 14);
    for (const q of g) { const [u, v] = c.P(q[0], 0, q[2]); c.K.ball(u, v, q[1], R0, '#343a42', 1, 14, SATIN); }
    tube(g.map(([x, y, q]) => [x + s * R0 * 0.96, y, q]), 0.018, '#0e1013', 1, SATIN, 6);
    for (const i of [1, 3]) for (const e of [-0.03, 0.03]) { const q = g[i]; rod([q[0], q[1] + R0 * 0.9, q[2] + e], [q[0], q[1] + R0 * 0.9 + 0.03, q[2]], 0.006, '#e8e4d8', 1, CLOTH, 5); }
    tube([[g[4][0] * 0.98, g[4][1] + R0, g[4][2]], [g[5][0], g[5][1] + R0 + 0.03, g[5][2] - 0.02], [g[6][0], g[6][1] + R0 + 0.01, g[6][2]]], 0.012, CHROME, 1.08);
  }
  // the sun pad over the engine, the bench, and the bow cushion
  const pad = (x0, x1, y0, y1, z0, z1, hex = LINEN) => c.R(...c.alongX(), x0 * k, x1 * k, z0, z1, Y(y0), Y(y1), 0.035, { t: 'roomWeave', c: hex }, 1, CLOTH);
  pbox(-0.52 * k, 0.52 * k, Y(0.6), Y(0.86), z(0.02), z(0.24), '#e4ded0', 1, null, GLOSS); pad(-0.52, 0.52, 0.86, 0.94, z(0.02), z(0.24));
  pbox(-0.5 * k, 0.5 * k, Y(0.6), Y(0.78), z(0.3), z(0.43), '#e4ded0', 1, null, GLOSS); pad(-0.5, 0.5, 0.78, 0.87, z(0.3), z(0.43)); pad(-0.5, 0.5, 0.87, 1.12, z(0.27), z(0.305));
  pbox(-0.3 * k, 0.3 * k, Y(0.6), Y(0.76), z(0.76), z(0.88), '#e4ded0', 1, null, GLOSS); pad(-0.32, 0.32, 0.76, 0.83, z(0.75), z(0.885));
  // the helm to starboard: a raked console, a lit screen, a wheel, a throttle, a smoked screen over it
  const x0 = -0.44 * k, x1 = -0.02 * k, z0 = z(0.53), z1 = z(0.64);
  pbox(x0, x1, Y(0.6), Y(0.98), z0, z1, '#e4ded0', 1, null, GLOSS);
  const top = [[x0, Y(0.98), z0], [x1, Y(0.98), z0], [x1, Y(1.12), z1], [x0, Y(1.12), z1]];
  face(top, [0, 0.6, z1], '#191c21', 1, SATIN);
  for (const [a, b] of [[x0, x0], [x1, x1]]) face([[a, Y(0.98), z0], [b, Y(0.98), z1], [b, Y(1.12), z1], [a, Y(1.12), z1]], [(x0 + x1) / 2, Y(1), z1], '#e4ded0', 0.95, GLOSS);
  const on2 = (u, v) => [x0 + (x1 - x0) * u, Y(0.98 + 0.14 * v) + 0.004, z0 + (z1 - z0) * v];
  c.K.quad(c.K.solid, [on2(0.3, 0.35), on2(0.7, 0.35), on2(0.7, 0.9), on2(0.3, 0.9)].map((q) => c.P(...q)), c.N(0, 0.95, -0.3), c.K.C('#1d6a8a', on ? 1.5 : 0.7), on ? GLOW : GLOSS, null, on);
  const wc = [(x0 + x1) / 2, Y(0.97), z0 - 0.06], ring = Array.from({ length: 15 }, (_, i) => { const a = i / 14 * TAU; return [wc[0] + Math.cos(a) * 0.14, wc[1] + Math.sin(a) * 0.11, wc[2] - Math.sin(a) * 0.075]; });
  tube(ring, 0.012, '#15171b', 1, LEATHER); for (const i of [1, 6, 11]) rod(wc, ring[i], 0.007, CHROME, 1.08); rod(wc, [wc[0], wc[1] + 0.01, z0 + 0.02], 0.016, '#3a4046');
  rod([x0 + 0.05, Y(1.02), z0 + 0.04], [x0 + 0.05, Y(1.13), z0 - 0.01], 0.009, CHROME, 1.08);
  c.K.quad(c.K.glass, [[x0 - 0.02, Y(1.12), z1], [x1 + 0.02, Y(1.12), z1], [x1, Y(1.3), z1 - 0.14], [x0, Y(1.3), z1 - 0.14]].map((q) => c.P(...q)), c.N(0, 0.4, 0.9), [0.4, 0.44, 0.48], GLOSS, null, true);
  tube([[x0 - 0.02, Y(1.12), z1], [x0, Y(1.3), z1 - 0.14], [x1, Y(1.3), z1 - 0.14], [x1 + 0.02, Y(1.12), z1]], 0.008, CHROME, 1.06);
  c.fit((x0 + x1) / 2, Y(1.1), z0 - 0.1, { k: 0.08, r: 0.5, shape: 'globe', near: 0.4, tint: [0.5, 1.1, 1.4] });
}

// ── a rack of boards and bottles ─────────────────────────────────────────────────────────────────────────
// Two paddle boards stood on end, a paddle between them, dive cylinders strapped in a row, fins and masks on a shelf
function waterrack(c) {
  const { pbox, lat, rod, hw, hd, h, K } = c;
  for (let i = 0, n = Math.round((h - 0.2) / 0.16); i < n; i++) pbox(-hw, hw, 0.14 + i * 0.16, 0.14 + i * 0.16 + 0.12, -hd, -hd + 0.022, '#b98a58', 1, TEAK, SATIN);
  for (const x of [-hw + 0.06, 0, hw - 0.06]) pbox(x - 0.025, x + 0.025, 0, h, -hd + 0.022, -hd + 0.05, '#3a4046', 1, null, METAL);
  pbox(-hw, hw, 0, 0.09, -hd, hd, '#3a4046', 1, null, METAL);
  // a board: a long rounded outline standing on its tail, a deck pad and a stripe down it
  const board = (cx, wide, hex, stripe) => {
    const y0 = 0.1, y1 = Math.min(h - 0.02, 2.3), zb = -hd + 0.09, zf = zb + 0.11, m = 14, half = (t) => wide * Math.pow(Math.max(0, Math.sin(Math.PI * (0.06 + 0.88 * t))), 0.42) * (t > 0.7 ? 1 - (t - 0.7) * 0.5 : 1);
    for (let i = 0; i < m; i++) {
      const t0 = i / m, t1 = (i + 1) / m, a = half(t0), b = half(t1), p0 = y0 + t0 * (y1 - y0), p1 = y0 + t1 * (y1 - y0), mid = [cx, (p0 + p1) / 2, (zb + zf) / 2];
      c.face([[cx - a, p0, zf], [cx + a, p0, zf], [cx + b, p1, zf], [cx - b, p1, zf]], mid, hex, 1.02, GLOSS); c.face([[cx - a, p0, zb], [cx + a, p0, zb], [cx + b, p1, zb], [cx - b, p1, zb]], mid, hex, 0.9, GLOSS);
      for (const s of [-1, 1]) c.face([[cx + s * a, p0, zb], [cx + s * a, p0, zf], [cx + s * b, p1, zf], [cx + s * b, p1, zb]], mid, stripe, 1, GLOSS);
      if (t0 > 0.25 && t1 < 0.62) c.face([[cx - a * 0.78, p0, zf + 0.004], [cx + a * 0.78, p0, zf + 0.004], [cx + b * 0.78, p1, zf + 0.004], [cx - b * 0.78, p1, zf + 0.004]], mid, '#22262b', 1, MATTE);
      else if (t0 >= 0.62) c.face([[cx - 0.035, p0, zf + 0.004], [cx + 0.035, p0, zf + 0.004], [cx + 0.035, p1, zf + 0.004], [cx - 0.035, p1, zf + 0.004]], mid, stripe, 1, GLOSS);
    }
    for (const y of [0.6, 1.75]) pbox(cx - wide - 0.03, cx + wide + 0.03, y, y + 0.045, zf + 0.005, zf + 0.012, '#15171a', 1, null, CLOTH);
  };
  board(-hw + 0.42, 0.33, '#f0ece2', '#1f7f96'); board(-hw + 1.12, 0.31, '#1f7f96', '#f0ece2');
  const px = -hw + 0.78, zp = -hd + 0.27;
  rod([px, 0.42, zp], [px, 2.02, zp], 0.014, '#2a2e33'); c.R(...c.alongY(), 0.1, 0.46, px - 0.085, px + 0.085, zp - 0.012, zp + 0.012, 0.011, '#e0902e', 1, GLOSS); pbox(px - 0.05, px + 0.05, 2.0, 2.03, zp - 0.014, zp + 0.014, '#2a2e33', 1, null, SATIN);
  // the cylinders in their cradle, valves up, a strap across
  const x0 = -hw + 1.6, n = Math.max(1, Math.min(4, Math.floor((hw - 0.06 - x0) / 0.21 + 0.6)));
  for (let i = 0; i < n; i++) {
    const x = x0 + i * 0.215, z = -hd + 0.19;
    lat(x, z, [[0, 0.09], [0.092, 0.09], [0.096, 0.13], [0.096, 0.66], [0.08, 0.73], [0.03, 0.765], [0.026, 0.8], [0, 0.8]], ['#e6b422', '#d8dce0', '#e6b422', '#1f7f96'][i], 1, 18, GLOSS);
    lat(x, z, [[0.097, 0.12], [0.1, 0.13], [0.1, 0.2], [0.097, 0.21]], '#15171a', 1, 18, SATIN);
    rod([x - 0.045, 0.815, z], [x + 0.05, 0.815, z], 0.012, CHROME, 1.06); lat(x, z, [[0.016, 0.8], [0.016, 0.85], [0, 0.852]], CHROME, 1.05, 10, METAL);
    const [u, v] = c.P(x + 0.06, 0, z); K.ball(u, v, 0.815, 0.02, '#15171a', 1, 8, SATIN);
  }
  pbox(x0 - 0.12, hw - 0.02, 0.48, 0.52, -hd + 0.288, -hd + 0.296, '#15171a', 1, null, CLOTH);
  // a shelf over them: masks, a coil of hose, and fins hung under it
  pbox(x0 - 0.14, hw, 1.42, 1.45, -hd + 0.02, -hd + 0.36, '#b98a58', 1, TEAK, SATIN);
  for (const [i, x] of [x0, x0 + 0.24].entries()) if (x < hw - 0.05) {
    c.R(...c.alongX(), x - 0.08, x + 0.08, -hd + 0.16, -hd + 0.25, 1.46, 1.56, 0.03, i ? '#1f7f96' : '#15171a', 1, SATIN);
    pbox(x - 0.062, x + 0.062, 1.478, 1.542, -hd + 0.251, -hd + 0.254, '#7fb8c8', 1.1, null, GLOSS);
    for (const s of [-1, 1]) c.R(...c.alongY(), 0.95, 1.4, x + s * 0.052 - 0.044, x + s * 0.052 + 0.044, -hd + 0.06, -hd + 0.1, 0.014, i ? '#1f7f96' : '#e0902e', 1, SATIN);
  }
  for (const rr of [0.13, 0.105, 0.08]) c.tube(Array.from({ length: 17 }, (_, i) => { const a = i / 16 * TAU; return [x0 + 0.12 + Math.cos(a) * rr, 1.86 + Math.sin(a) * rr, -hd + 0.07]; }), 0.012, '#e6b422', 1, SATIN, 6);
}

// ── a life raft ──────────────────────────────────────────────────────────────────────────────────────────
// A white canister lying in a steel cradle, two bands round it, its words on its side and its release at one end
function liferaft(c) {
  const { pbox, rod, hw, hd, h, p } = c, rad = Math.min(hd - 0.05, (h - 0.14) / 2), cy = h - rad, x0 = -hw + 0.06, x1 = hw - 0.06, n = 24;
  const at = (x, a, r = rad) => [x, cy + Math.sin(a) * r, Math.cos(a) * r];
  const band = (xa, ra, xb, rb, hex, k = 1, surf = GLOSS) => { for (let i = 0; i < n; i++) { const a0 = i / n * TAU, a1 = (i + 1) / n * TAU; c.face([at(xa, a0, ra), at(xb, a0, rb), at(xb, a1, rb), at(xa, a1, ra)], [(x0 + x1) / 2, cy, 0], hex, k, surf); } };
  const e = 0.09;
  band(x0, rad * 0.62, x0 + e * 0.35, rad * 0.88, '#f0ede4'); band(x0 + e * 0.35, rad * 0.88, x0 + e, rad, '#f0ede4'); band(x0 + e, rad, x1 - e, rad, '#f0ede4'); band(x1 - e, rad, x1 - e * 0.35, rad * 0.88, '#f0ede4'); band(x1 - e * 0.35, rad * 0.88, x1, rad * 0.62, '#f0ede4');
  band(x0, 0.001, x0, rad * 0.62, '#e4e0d6'); band(x1, rad * 0.62, x1, 0.001, '#e4e0d6');
  band(-0.012, rad + 0.006, 0.012, rad + 0.006, '#1c1e22', 1, SATIN);
  for (const x of [-hw * 0.52, hw * 0.52]) {
    band(x - 0.022, rad + 0.005, x + 0.022, rad + 0.005, '#d8782a', 1, CLOTH);
    // the cradle under each band, bolted down
    for (const s of [-1, 1]) { rod([x, 0.02, s * (hd - 0.02)], [x, cy - rad * 0.5, s * rad * 0.9], 0.02, CHROME, 1.04); pbox(x - 0.05, x + 0.05, 0, 0.018, s < 0 ? -hd : hd - 0.09, s < 0 ? -hd + 0.09 : hd, STEEL, 1, null, METAL); }
    rod([x, 0.035, -hd + 0.03], [x, 0.035, hd - 0.03], 0.018, CHROME, 1.02);
  }
  c.letters(p.label || 'LIFE RAFT', 0, cy + 0.045, rad + 0.009, 0.075, '#b8281e'); c.letters('PULL PAINTER TO INFLATE', 0, cy - 0.055, rad + 0.009, 0.026, '#22262a');
  pbox(hw - 0.07, hw - 0.01, cy - 0.05, cy + 0.03, rad * 0.55, rad * 0.55 + 0.05, '#b8281e', 1, null, SATIN);
}

// ── a sun pad ────────────────────────────────────────────────────────────────────────────────────────────
// A long low teak base with a deep mattress in cream canvas, its back edge raised in bolsters, and towels folded at one end
function sunpad(c) {
  const { pbox, hw, hd, h, p } = c, base = 0.2, n = Math.max(1, Math.round(p.w / 0.85)), w = (p.w - 0.12) / n, cream = { t: 'roomWeave', c: '#e9e0cc' };
  pbox(-hw + 0.1, hw - 0.1, 0, 0.07, -hd + 0.1, hd - 0.1, '#15171a', 1, null, SATIN);
  pbox(-hw, hw, 0.07, base, -hd, hd, '#b98a58', 1, TEAK, SATIN);
  for (let i = 0; i < n; i++) {
    const x0 = -hw + 0.06 + i * w, x1 = x0 + w;
    c.R(...c.alongZ(), -hd + 0.34, hd - 0.05, x0 + 0.008, x1 - 0.008, base, 0.42, 0.05, cream, 1, CLOTH);
    // the raised back, leaning, and a head roll on it
    c.R(...c.alongX(), x0 + 0.008, x1 - 0.008, -hd + 0.06, -hd + 0.36, base, h, 0.06, cream, 0.97, CLOTH);
    c.R(...c.alongX(), x0 + 0.1, x1 - 0.1, -hd + 0.34, -hd + 0.5, 0.42, 0.55, 0.06, i % 2 ? '#2f6f7c' : '#d8cdb4', 1, CLOTH);
  }
  for (let i = 0; i < 4; i++) c.R(...c.alongX(), hw - 0.52, hw - 0.14, hd - 0.42, hd - 0.14, 0.42 + i * 0.045, 0.462 + i * 0.045, 0.018, '#f6f3ea', 1.03 - i * 0.01, CLOTH);
  pbox(-hw + 0.1, hw - 0.1, 0.05, 0.062, hd - 0.012, hd - 0.004, '#8fe8f0', c.on ? 1.8 : 0.8, null, c.on ? GLOW : MATTE);
}

// ── a hot tub ────────────────────────────────────────────────────────────────────────────────────────────
// A square teak surround with a tiled lip, a step up to it, and a round pool of water lit from underneath, broken where the
// jets come up. The sitters are in it (room-layout.js contribute), so the water is what hides the rest of them
function jacuzzi(c) {
  const { pbox, lat, K, hw, hd, h, on, r } = c, R = Math.min(hw, hd) - 0.2, y = h - 0.11, n = 40, lip = h, [cu, cv] = c.P(0, 0, 0);
  const boards = Math.round((h - 0.1) / 0.09);
  for (let i = 0; i < boards; i++) { const y0 = 0.04 + i * (h - 0.1) / boards, y1 = y0 + (h - 0.1) / boards - 0.012; for (const s of [-1, 1]) { pbox(-hw + 0.03, hw - 0.03, y0, y1, s < 0 ? -hd + 0.03 : hd - 0.055, s < 0 ? -hd + 0.055 : hd - 0.03, '#b98a58', 1, TEAK, SATIN); pbox(s < 0 ? -hw + 0.03 : hw - 0.055, s < 0 ? -hw + 0.055 : hw - 0.03, y0, y1, -hd + 0.03, hd - 0.03, '#b98a58', 1, TEAK, SATIN); } }
  pbox(-hw + 0.06, hw - 0.06, 0, h - 0.07, -hd + 0.06, -hd + 0.08, '#0c1a1e', 1, null, MATTE);
  // the lip: pale stone, from the square out to the round
  const at = (a, q) => [Math.cos(a) * q, Math.sin(a) * q], sq = (a) => { const [x, z] = at(a, 1), m = Math.max(Math.abs(x) / hw, Math.abs(z) / hd); return [x / m, z / m]; };
  for (let i = 0; i < n; i++) {
    const a0 = i / n * TAU, a1 = (i + 1) / n * TAU, o0 = sq(a0), o1 = sq(a1), i0 = at(a0, R), i1 = at(a1, R), am = (a0 + a1) / 2;
    const q = [o0, o1, i1, i0].map(([x, z]) => c.P(x, lip, z));
    K.quad(K.TB('roomMarble'), q, c.N(0, 1, 0), K.C('#efeae0', 1.02), GLOSS, q.map((s) => [s[0] / 1.4, s[1] / 1.4]));
    c.face([[o0[0], lip, o0[1]], [o1[0], lip, o1[1]], [o1[0], lip - 0.06, o1[1]], [o0[0], lip - 0.06, o0[1]]], [0, lip - 0.03, 0], '#e2dccf', 1, GLOSS);
    // the inside, tiled blue down to the water
    K.quad(K.solid, [[i0[0], lip, i0[1]], [i1[0], lip, i1[1]], [i1[0], y, i1[1]], [i0[0], y, i0[1]]].map((s) => c.P(...s)), c.N(-Math.cos(am), 0, -Math.sin(am)), K.C(i % 2 ? '#2aa0b0' : '#1f8898', on ? 1.2 : 0.9), GLOSS);
  }
  lat(0, 0, [[R + 0.012, lip + 0.001], [R - 0.01, lip + 0.003]], CHROME, 1.08, n, METAL);
  // the water: brighter to the middle, where the lamp is, and white where it boils
  const rings = [[R, '#1c96a8', 1.28], [R * 0.78, '#2cb8c8', 1.42], [R * 0.52, '#48d4de', 1.6], [R * 0.24, '#8cf0f2', 1.8]];
  for (let i = 0; i < rings.length; i++) { const [q, hex, k] = rings[i], q1 = rings[i + 1]?.[0] || 0; lat(0, 0, [[q, y + 0.0004 * i], [q1, y + 0.0004 * i + 0.0002]], on ? hex : '#1a5560', on ? k : 0.9, n, on ? GLOW : GLOSS); }
  for (let i = 0; i < 90; i++) { const jet = (i % 6) / 6 * TAU + 0.5, d = R * 0.62, a = r() * TAU, e = r() * 0.15, x = Math.cos(jet) * d + Math.cos(a) * e, z = Math.sin(jet) * d + Math.sin(a) * e, s = 0.012 + r() * 0.022, [u, v] = c.P(x, 0, z); K.ball(u, v, y + 0.002, s, '#dff8fa', on ? 1.22 : 1, 6, SATIN); }
  void cu; void cv;
  // the step up, in teak, and the rail by it
  pbox(-0.45, 0.45, 0, h * 0.46, hd - 0.03, hd + 0.0, '#b98a58', 1, TEAK, SATIN);
  c.tube([[hw - 0.16, lip, hd - 0.1], [hw - 0.16, lip + 0.4, hd - 0.1], [hw - 0.16, lip + 0.46, hd - 0.18], [hw - 0.16, lip + 0.4, hd - 0.42], [hw - 0.16, lip, hd - 0.46]], 0.017, CHROME, 1.1);
  c.fit(0, h + 0.15, 0, { k: 0.7, r: 1.3, shape: 'up', near: 0.4, tint: [0.35, 1.2, 1.4] });
}

// ── seats with a back that wraps round you ──────────────────────────────────────────────────────────────
// The back and arms as one curved shell, padded inside and hard outside: `span` degrees each side of straight back, its top
// falling from `hi` behind you to `lo` at its ends, leaning out by `lean` metres at the top.
function shell(c, { rx, rz, t, z0 = 0, y0, hi, lo, span, lean, inside, outside, n = 16, surf = LEATHER }) {
  const { K, P, N } = c, top = (q) => hi - (hi - lo) * Math.pow(Math.min(1, Math.max(0, (Math.abs(q) - 0.42) / 0.58)), 1.4);
  const at = (q, r, y) => { const a = q * span * Math.PI / 180, f = 1 + lean * (y - y0) / (hi - y0) / rx; return [Math.sin(a) * (rx + r) * f, y, z0 - Math.cos(a) * (rz + r) * f]; };
  const quad = (ps, nx, ny, nz, hex, k) => K.quad(K.solid, ps.map((p) => P(...p)), N(nx, ny, nz), K.C(hex, k), surf);
  for (let i = 0; i < n; i++) {
    const q0 = i / n * 2 - 1, q1 = (i + 1) / n * 2 - 1, m = (q0 + q1) / 2 * span * Math.PI / 180, sx = Math.sin(m), sz = -Math.cos(m), h0 = top(q0), h1 = top(q1);
    quad([at(q0, 0, y0), at(q1, 0, y0), at(q1, 0, h1 - 0.02), at(q0, 0, h0 - 0.02)], sx, 0, sz, outside, 0.95);
    quad([at(q0, -t, y0), at(q1, -t, y0), at(q1, -t, h1 - 0.02), at(q0, -t, h0 - 0.02)], -sx, 0.1, -sz, inside, 1);
    // the padded top: two slopes up to a crown, so its edge catches the light
    quad([at(q0, 0, h0 - 0.02), at(q1, 0, h1 - 0.02), at(q1, -t * 0.5, h1), at(q0, -t * 0.5, h0)], sx * 0.5, 0.86, sz * 0.5, inside, 1.05);
    quad([at(q0, -t, h0 - 0.02), at(q1, -t, h1 - 0.02), at(q1, -t * 0.5, h1), at(q0, -t * 0.5, h0)], -sx * 0.5, 0.86, -sz * 0.5, inside, 1.08);
    quad([at(q0, 0, y0), at(q1, 0, y0), at(q1, -t, y0), at(q0, -t, y0)], 0, -1, 0, outside, 0.7);
    // channels stitched down the inside, every other panel a shade off
    if (i % 2) quad([at(q0, -t - 0.001, y0), at(q0 + 0.012, -t - 0.001, y0), at(q0 + 0.012, -t - 0.001, h0 - 0.03), at(q0, -t - 0.001, h0 - 0.03)], -sx, 0, -sz, inside, 0.62);
  }
  for (const s of [-1, 1]) { const a = s * span * Math.PI / 180, h = top(s); quad([at(s, 0, y0), at(s, -t, y0), at(s, -t, h - 0.02), at(s, 0, h - 0.02)], s * Math.cos(a), 0, Math.sin(Math.abs(a)), inside, 0.95); }
}

// A DINING CHAIR (form 'chair', dress 'dining'): tapered legs in brass shoes, a round-cornered seat, a low back round you
function diningchair(c) {
  const { p, lat, rod, hw, hd, h, R } = c, fab = p.fabric || '#d8cdb9', wood = p.wood || '#2b1b13', sy = 0.44;
  for (const [x, z, lx, lz] of [[-hw + 0.07, hd - 0.08, -0.01, 0.02], [hw - 0.07, hd - 0.08, 0.01, 0.02], [-hw + 0.09, -hd + 0.09, -0.02, -0.03], [hw - 0.09, -hd + 0.09, 0.02, -0.03]]) {
    rod([x, sy - 0.06, z], [x + lx, 0.06, z + lz], 0.017, wood, 1, SATIN, 8); lat(x + lx, z + lz, [[0.012, 0], [0.018, 0.004], [0.019, 0.07], [0, 0.072]], BRASS, 1.08, 10, METAL);
  }
  R(...c.alongX(), -hw + 0.04, hw - 0.04, -hd + 0.06, hd - 0.02, sy - 0.08, sy - 0.02, 0.025, { t: 'roomOak', c: wood }, 1, SATIN);
  R(...c.alongX(), -hw + 0.045, hw - 0.045, -hd + 0.08, hd - 0.01, sy - 0.02, sy + 0.06, 0.035, fab, 1.02, LEATHER);
  shell(c, { rx: hw - 0.03, rz: hd - 0.03, t: 0.05, z0: 0.01, y0: sy - 0.01, hi: h, lo: h - 0.17, span: 84, lean: 0.03, inside: fab, outside: wood });
}

// A CLUB CHAIR (form 'armchair', dress 'club'): a deep tub on a brass plinth that turns
function clubchair(c) {
  const { p, lat, hw, hd, h, R } = c, fab = p.fabric || '#8a5530', out = p.wood || '#2b1b13', sy = 0.4;
  lat(0, 0, [[0, 0], [0.27, 0], [0.275, 0.012], [0.262, 0.024], [0, 0.026]], BRASS, 1.08, 28, METAL);
  lat(0, 0, [[0.2, 0.024], [0.2, 0.1], [0, 0.1]], DARK, 1, 20, SATIN);
  lat(0, 0, [[0, 0.1], [hw - 0.09, 0.1], [hw - 0.05, 0.14], [hw - 0.05, 0.26], [0, 0.26]], out, 1, 28, LEATHER);
  R(...c.alongX(), -hw + 0.13, hw - 0.13, -hd + 0.14, hd - 0.03, 0.2, sy - 0.08, 0.05, fab, 0.94, LEATHER);
  R(...c.alongX(), -hw + 0.13, hw - 0.13, -hd + 0.16, hd + 0.0, sy - 0.08, sy + 0.06, 0.06, fab, 1.04, LEATHER);
  shell(c, { rx: hw - 0.02, rz: hd - 0.04, t: 0.11, z0: 0.02, y0: 0.14, hi: h - 0.06, lo: 0.6, span: 112, lean: 0.05, inside: fab, outside: out, n: 22 });
}

// ── a ship's galley in steel ─────────────────────────────────────────────────────────────────────────────
// One base unit: a kicked-in plinth, brushed doors with a slot to pull them by, a steel top and the fiddle rail along its
// front that stops things sliding off. `hole` is a sink's bowl, [x0, x1, z0, z1], left out of the top.
const PLATE = { t: 'roomSteel', c: '#c2c9ce' }, DOOR = { t: 'roomSteel', c: '#aab3b9' };
function steelunit(c, hole = null) {
  const { p, pbox, tube, rod, hw, hd, h } = c, n = Math.max(1, Math.round(p.w / 0.52)), w = p.w / n, zf = hd - 0.02;
  pbox(-hw + 0.02, hw - 0.02, 0, 0.1, -hd, hd - 0.08, '#17191b', 1, null, MATTE);
  pbox(-hw, hw, 0.1, h - (hole ? 0.3 : 0.035), -hd, zf - 0.012, '#8b949a', 1, DOOR, METAL);
  for (let i = 0; i < n; i++) {
    const x0 = -hw + i * w + 0.006, x1 = x0 + w - 0.012;
    pbox(x0 - 0.006, x1 + 0.006, 0.1, h - 0.035, zf - 0.013, zf - 0.008, '#22262a', 1, null, MATTE);
    pbox(x0, x1, 0.112, h - 0.09, zf - 0.008, zf + 0.004, '#aab3b9', 1.02, DOOR, METAL);
    pbox(x0 + 0.05, x1 - 0.05, h - 0.135, h - 0.11, zf + 0.0035, zf + 0.0048, '#1a1d20', 1, null, MATTE);
    pbox(x0, x1, h - 0.082, h - 0.04, zf - 0.008, zf + 0.002, '#b8c0c5', 1.04, DOOR, METAL);
  }
  if (hole) {
    const [a, b, q, e] = hole;
    for (const r of [[-hw, a, -hd, hd], [b, hw, -hd, hd], [a, b, -hd, q], [a, b, e, hd]]) pbox(r[0], r[1], h - 0.035, h, r[2], r[3], '#c2c9ce', 1.04, PLATE, METAL);
    for (const r of [[a - 0.006, a, q, e], [b, b + 0.006, q, e], [a, b, q - 0.006, q], [a, b, e, e + 0.006]]) pbox(r[0], r[1], h - 0.27, h - 0.002, r[2], r[3], '#9aa3a9', 0.95, null, METAL);
    pbox(a, b, h - 0.275, h - 0.268, q, e, '#8a9399', 0.9, null, METAL);
    pbox((a + b) / 2 - 0.035, (a + b) / 2 + 0.035, h - 0.268, h - 0.265, (q + e) / 2 - 0.035, (q + e) / 2 + 0.035, '#2a2e32', 1, null, METAL);
  } else pbox(-hw, hw, h - 0.035, h, -hd, hd, '#c2c9ce', 1.04, PLATE, METAL);
  // the splash up the wall behind it
  pbox(-hw, hw, h, h + 0.12, -hd, -hd + 0.012, '#b4bcc1', 1, PLATE, METAL);
  const posts = Math.max(2, Math.round(p.w / 0.45) + 1);
  for (let i = 0; i < posts; i++) { const x = -hw + 0.03 + i * (p.w - 0.06) / (posts - 1); rod([x, h, hd - 0.02], [x, h + 0.045, hd - 0.02], 0.005, CHROME, 1.05); }
  tube([[-hw + 0.03, h + 0.045, hd - 0.02], [hw - 0.03, h + 0.045, hd - 0.02]], 0.007, CHROME, 1.12);
}
const mug = (c, x, z, hex) => { const { lat, rod, h } = c; lat(x, z, [[0, h], [0.036, h], [0.04, h + 0.09], [0.035, h + 0.09], [0.033, h + 0.01], [0, h + 0.01]], hex, 1, 14, GLOSS); rod([x + 0.04, h + 0.07, z], [x + 0.058, h + 0.045, z], 0.006, hex, 0.95, GLOSS, 6); rod([x + 0.058, h + 0.045, z], [x + 0.038, h + 0.022, z], 0.006, hex, 0.95, GLOSS, 6); };
const plate = (c, x, z, y, r) => c.lat(x, z, [[0, y], [r * 0.6, y], [r, y + 0.014], [r * 0.97, y + 0.017], [r * 0.6, y + 0.006], [0, y + 0.005]], '#f4f1ea', 1.02, 22, GLOSS);

// chopping: a board with a lemon cut on it, and the knives in a block
function prepunit(c) {
  const { pbox, lat, rod, hw, hd, h } = c; steelunit(c);
  pbox(-0.26, 0.2, h, h + 0.028, -0.17, 0.15, '#b98a58', 1, TEAK, SATIN);
  for (const [x, z] of [[-0.1, -0.03], [-0.02, 0.05]]) { lat(x, z, [[0, h + 0.028], [0.03, h + 0.032], [0.034, h + 0.05], [0, h + 0.05]], '#e8c832', 1, 14, SATIN); lat(x, z, [[0, h + 0.0505], [0.029, h + 0.0505]], '#f6ec9a', 1.05, 14, GLOSS); }
  pbox(0.0, 0.17, h + 0.028, h + 0.031, 0.075, 0.105, '#d8dee2', 1.1, null, METAL); pbox(-0.1, 0.0, h + 0.028, h + 0.046, 0.08, 0.1, '#1a1a1c', 1, null, SATIN);
  pbox(hw - 0.3, hw - 0.12, h, h + 0.2, -hd + 0.06, -hd + 0.18, '#2b1b13', 1, EBONY, SATIN);
  for (let i = 0; i < 5; i++) { const x = hw - 0.28 + i * 0.035; rod([x, h + 0.2, -hd + 0.12], [x, h + 0.29, -hd + 0.15], 0.009, '#151517', 1, SATIN, 6); }
}
function coffeeunit(c) { steelunit(c); const { hw, lat, h, hd } = c; for (let i = 0; i < 4; i++) mug(c, -hw + 0.12 + i * 0.12, 0.12 - (i % 2) * 0.06, ['#f2efe8', '#1f2e4a', '#f2efe8', '#7a2a24'][i]); lat(-hw + 0.14, -hd + 0.14, [[0, h], [0.055, h], [0.055, h + 0.15], [0.05, h + 0.16], [0, h + 0.16]], '#3a2417', 1, 18, GLOSS); lat(-hw + 0.14, -hd + 0.14, [[0, h + 0.16], [0.056, h + 0.16], [0.056, h + 0.185], [0, h + 0.19]], CHROME, 1.05, 18, METAL); }
// the pass: a rail over it with two heat lamps, and what's waiting under them
function passunit(c) {
  const { lat, rod, tube, fit, hw, hd, h, on } = c; steelunit(c);
  for (const s of [-1, 1]) rod([s * (hw - 0.08), h, -hd + 0.07], [s * (hw - 0.08), h + 0.66, -hd + 0.07], 0.012, CHROME, 1.05);
  tube([[-hw + 0.08, h + 0.66, -hd + 0.07], [hw - 0.08, h + 0.66, -hd + 0.07]], 0.014, CHROME, 1.1);
  for (const x of [-hw * 0.42, hw * 0.42]) {
    rod([x, h + 0.66, -hd + 0.07], [x, h + 0.6, 0.0], 0.007, CHROME, 1.05); rod([x, h + 0.6, 0], [x, h + 0.52, 0], 0.005, '#1c1c1e', 1);
    lat(x, 0, [[0.012, h + 0.53], [0.05, h + 0.5], [0.095, h + 0.42], [0.09, h + 0.42], [0.045, h + 0.49], [0, h + 0.5]], '#b4682a', 1.05, 22, METAL);
    lat(x, 0, [[0, h + 0.425], [0.04, h + 0.43], [0.03, h + 0.47], [0, h + 0.48]], on ? '#ff9a4a' : '#8a7a68', on ? 2.0 : 0.9, 14, on ? LAMP : GLOSS);
    if (on) fit(x, h + 0.38, 0, { k: 0.4, r: 0.35, shape: 'down', tint: [1.5, 0.78, 0.36], near: 0.3 });
  }
  plate(c, -hw * 0.42, 0.02, h, 0.13); lat(-hw * 0.42, 0.02, [[0, h + 0.006], [0.05, h + 0.012], [0.042, h + 0.035], [0, h + 0.042]], '#9a5a34', 1, 12, GLOSS); for (let i = 0; i < 5; i++) lat(-hw * 0.42 + 0.06 * Math.cos(i * 1.25), 0.02 + 0.06 * Math.sin(i * 1.25), [[0, h + 0.006], [0.012, h + 0.012], [0, h + 0.024]], '#4a8a3a', 1, 7, MATTE);
  for (let i = 0; i < 5; i++) plate(c, hw * 0.42, 0.02, h + i * 0.013, 0.13);
}
// pastry: a slab of marble let into the top, floured, with a pin and a bowl
function pastryunit(c) {
  const { K, pbox, lat, rod, flat, P, N, hw, h, r } = c; steelunit(c);
  const q = [[-hw + 0.08, -0.17], [hw - 0.3, -0.17], [hw - 0.3, 0.17], [-hw + 0.08, 0.17]].map(([x, z]) => P(x, h + 0.003, z));
  K.quad(K.TB('roomMarble'), q, N(0, 1, 0), K.C('#efeae0', 1.04), GLOSS, q.map((s) => [s[0] / 1.4, s[1] / 1.4]));
  for (let i = 0; i < 16; i++) { const x = -hw * 0.3 + (r() - 0.5) * 0.4, z = (r() - 0.5) * 0.24, s = 0.012 + r() * 0.03; flat([[x - s, z - s * 0.6], [x + s, z - s * 0.4], [x + s * 0.7, z + s * 0.6], [x - s * 0.6, z + s * 0.5]], h + 0.0036 + i * 0.00004, '#ffffff', 1.02); }
  rod([-hw * 0.3 - 0.17, h + 0.03, 0.06], [-hw * 0.3 + 0.17, h + 0.03, 0.02], 0.026, '#c89a64', 1, SATIN, 12); for (const s of [-1, 1]) rod([-hw * 0.3 + s * 0.17, h + 0.03, 0.04 - s * 0.02], [-hw * 0.3 + s * 0.24, h + 0.03, 0.04 - s * 0.028], 0.011, '#8a5a34', 1, SATIN, 8);
  lat(hw - 0.16, -0.02, [[0, h], [0.05, h], [0.1, h + 0.07], [0.11, h + 0.1], [0.104, h + 0.1], [0.092, h + 0.07], [0, h + 0.02]], '#5f8aa0', 1, 22, GLOSS); lat(hw - 0.16, -0.02, [[0, h + 0.078], [0.09, h + 0.07]], '#fbf8f0', 1.03, 18, MATTE); void pbox;
}
// the sink: a deep bowl, a sprung hose on an arm over it, and a rack of plates beside it
function galleysink(c) {
  const { lat, rod, tube, hw, hd, h } = c, x = -hw * 0.3; steelunit(c, [x - 0.27, x + 0.27, -0.17, 0.17]);
  lat(x, -hd + 0.07, [[0, h], [0.028, h], [0.028, h + 0.012], [0.016, h + 0.02], [0.016, h + 0.3], [0, h + 0.3]], CHROME, 1.05, 14, METAL);
  const arc = []; for (let i = 0; i <= 12; i++) { const a = i / 12 * Math.PI; arc.push([x, h + 0.3 + Math.sin(a) * 0.12, -hd + 0.07 + (1 - Math.cos(a)) * 0.1]); } tube(arc, 0.011, '#5a6268', 1, METAL, 8);
  rod([x, h + 0.3, -hd + 0.27], [x, h + 0.2, -hd + 0.27], 0.017, '#1c1e20', 1, SATIN, 10); rod([x + 0.016, h + 0.08, -hd + 0.07], [x + 0.08, h + 0.1, -hd + 0.07], 0.006, CHROME, 1.05);
  const u = hw * 0.55; for (const z of [-0.12, 0.12]) tube([[u - 0.18, h + 0.02, z], [u + 0.18, h + 0.02, z]], 0.005, CHROME, 1.05);
  for (let i = 0; i < 7; i++) { const a = u - 0.15 + i * 0.05, n = 14; for (let j = 0; j < n; j++) { const g0 = j / n * TAU, g1 = (j + 1) / n * TAU, at = (g) => [a + Math.sin(g) * 0.03, h + 0.13 + Math.sin(g) * 0.11, Math.cos(g) * 0.11]; if (i < 5) c.face([[a, h + 0.13, 0], at(g0), at(g1), [a, h + 0.13, 0]], [a - 1, h, 0], '#f1eee6', 1, GLOSS); } }
}
// a steel desk with its log open on it, the page ruled and half full
function shipdesk(c) {
  const { pbox, flat, line, rod, lat, fit, hw, hd, h, on } = c;
  pbox(-hw, hw, h - 0.03, h, -hd, hd, '#8b949a', 1, { t: 'roomSteel', c: '#98a2a8' }, METAL);
  for (const s of [-1, 1]) { const x0 = s < 0 ? -hw + 0.02 : hw - 0.44; pbox(x0, x0 + 0.42, 0.06, h - 0.03, -hd + 0.03, hd - 0.03, '#59636a', 1, { t: 'roomSteel', c: '#6a757c' }, METAL); for (let i = 0; i < 3; i++) { const y = 0.1 + i * 0.2; pbox(x0 + 0.015, x0 + 0.405, y, y + 0.18, hd - 0.03, hd - 0.018, '#6a757c', 1.05, { t: 'roomSteel', c: '#7c878e' }, METAL); pbox(x0 + 0.14, x0 + 0.28, y + 0.12, y + 0.138, hd - 0.018, hd - 0.004, '#c4ccd2', 1.05, null, METAL); } }
  pbox(-0.24, 0.24, h, h + 0.018, -0.15, 0.17, '#5a2320', 1, null, SATIN);
  for (const s of [-1, 1]) { const x0 = s < 0 ? -0.228 : 0.004, x1 = x0 + 0.224; pbox(x0, x1, h + 0.018, h + 0.026, -0.14, 0.16, '#f2ecdc', 1, null, MATTE); for (let i = 0; i < 11; i++) { const z = -0.115 + i * 0.024; line([[x0 + 0.012, z], [x1 - 0.012, z]], h + 0.0264, 0.0012, '#8aa0b8'); if (s < 0 ? i < 11 : i < 5) line([[x1 - 0.02, z - 0.006], [x1 - 0.02 - 0.05 - (i * 37 % 11) * 0.011, z - 0.006]], h + 0.0267, 0.005, '#22304a'); } }
  rod([0.1, h + 0.034, 0.1], [-0.04, h + 0.034, 0.13], 0.005, '#1c1c1e', 1, SATIN, 6);
  const lx = hw - 0.2, lz = -hd + 0.14; lat(lx, lz, [[0, h], [0.075, h], [0.075, h + 0.018], [0.015, h + 0.026], [0, h + 0.026]], DARK, 1, 18, SATIN);
  rod([lx, h + 0.02, lz], [lx, h + 0.36, lz + 0.03], 0.009, DARK, 1); rod([lx, h + 0.36, lz + 0.03], [lx - 0.2, h + 0.42, lz + 0.12], 0.008, DARK, 1);
  lat(lx - 0.2, lz + 0.12, [[0.018, h + 0.44], [0.075, h + 0.36], [0.07, h + 0.36], [0, h + 0.42]], '#3a464c', 1, 18, SATIN); lat(lx - 0.2, lz + 0.12, [[0, h + 0.362], [0.05, h + 0.366]], on ? '#fff0d0' : '#b8b0a0', on ? 2 : 0.8, 14, on ? LAMP : MATTE);
  if (on) fit(lx - 0.2, h + 0.33, lz + 0.12, { k: 0.35, r: 0.4, shape: 'down', tint: [1.15, 0.95, 0.72], near: 0.3 }); void flat;
}

// ── a cabin's bed ───────────────────────────────────────────────────────────────────────────────────────
// A built-in berth as wide as its row says (the 'platform' form takes 84 cm of that for its own bedside shelves, which a
// single hasn't got): drawers under it, a board down each side so nobody rolls out, white linen turned down over the
// blanket (look.fabric), a padded headboard and a reading lamp. The mattress is at the platform's height, so people lie on it.
function berth(c) {
  const { p, pbox, rod, lat, fit, hw, hd, on, R } = c, top = 0.5, blanket = { t: 'roomWeave', c: p.fabric || '#6a2a28' }, wood = { t: 'roomOak', c: p.wood || '#5a3a26' }, linen = { t: 'roomWeave', c: '#efece3' };
  const n = p.w > 1.2 ? 2 : 1;
  pbox(-hw + 0.05, hw - 0.05, 0, 0.07, -hd + 0.05, hd - 0.07, '#111214', 1, null, MATTE);
  pbox(-hw, hw, 0.07, 0.34, -hd, hd - 0.012, '#8a6040', 1, wood, SATIN);
  for (let i = 0; i < n; i++) { const w = (p.w - 0.06) / n, x0 = -hw + 0.03 + i * w; pbox(x0 + 0.006, x0 + w - 0.006, 0.1, 0.31, hd - 0.012, hd, '#8a6040', 1.08, wood, SATIN); pbox(x0 + w / 2 - 0.06, x0 + w / 2 + 0.06, 0.2, 0.212, hd, hd + 0.01, BRASS, 1.05, null, METAL); }
  // the boards, dipped in the middle of each side to get in by
  for (const s of [-1, 1]) { const x = s * (hw - 0.012); for (const [z0, z1, y] of [[-hd, -hd * 0.3, 0.56], [-hd * 0.3, hd * 0.62, 0.42], [hd * 0.62, hd, 0.56]]) pbox(x - 0.012, x + 0.012, 0.34, y, z0, z1, '#8a6040', 1.04, wood, SATIN); }
  R(...c.alongZ(), -hd + 0.06, hd - 0.03, -hw + 0.03, hw - 0.03, 0.34, top, 0.05, linen, 1, CLOTH);
  // the blanket, tucked in, and the sheet turned down over it
  R(...c.alongZ(), -hd + 0.72, hd - 0.02, -hw + 0.024, hw - 0.024, top - 0.06, top + 0.03, 0.03, blanket, 1, CLOTH);
  R(...c.alongZ(), -hd + 0.62, -hd + 0.84, -hw + 0.022, hw - 0.022, top - 0.05, top + 0.042, 0.022, linen, 1.05, CLOTH);
  // a second one folded across the foot, a shade lighter
  R(...c.alongZ(), hd - 0.42, hd - 0.1, -hw + 0.05, hw - 0.05, top + 0.03, top + 0.075, 0.02, blanket, 1.28, CLOTH);
  const pw = (p.w - 0.16) / n;
  for (let i = 0; i < n; i++) { const x0 = -hw + 0.08 + i * pw; R(...c.alongX(), x0 + 0.03, x0 + pw - 0.03, -hd + 0.14, -hd + 0.5, top - 0.01, top + 0.12, 0.055, { t: 'roomTicking', c: '#f6f3ea' }, 1.04, CLOTH); }
  // the headboard, and a lamp on it over each pillow
  const m = Math.max(2, Math.round(p.w / 0.4));
  for (let i = 0; i < m; i++) { const x0 = -hw + i * p.w / m; R(...c.alongX(), x0 + 0.003, x0 + p.w / m - 0.003, -hd, -hd + 0.07, 0.34, 1.06, 0.03, { t: 'roomWeave', c: '#b7a58c' }, 1, CLOTH); }
  pbox(-hw, hw, 1.06, 1.085, -hd, -hd + 0.09, '#8a6040', 1.05, wood, SATIN);
  for (let i = 0; i < n; i++) {
    const x = n > 1 ? (i ? 1 : -1) * (hw - 0.22) : hw - 0.18;
    rod([x, 0.92, -hd + 0.07], [x, 0.94, -hd + 0.2], 0.007, BRASS, 1.08);
    lat(x, -hd + 0.21, [[0.012, 0.985], [0.03, 0.97], [0.05, 0.9], [0.046, 0.9], [0, 0.965]], BRASS, 1.05, 18, METAL);
    lat(x, -hd + 0.21, [[0, 0.905], [0.036, 0.908]], on ? '#ffe6b8' : '#b8ae9a', on ? 1.9 : 0.8, 14, on ? LAMP : MATTE);
    if (on) fit(x, 0.88, -hd + 0.22, { k: 0.3, r: 0.4, shape: 'down', tint: [1.2, 0.92, 0.62], near: 0.3 });
  }
}

// a look of a form everybody has: 'form dress'
const DRESSED = Object.freeze({ 'chair dining': diningchair, 'armchair club': clubchair, 'counter prep': prepunit, 'counter coffee': coffeeunit, 'counter pass': passunit, 'counter pastry': pastryunit, 'counter steel': steelunit, 'kitchen galley': galleysink, 'desk ship': shipdesk, 'platform berth': berth });

// what a sea adds to a cooker that's drawn as it always is: a rail round its top, and a pair of arms to hold a pan
function pansafe(c) {
  const { rod, tube, hw, hd, h } = c, y = h + 0.05, x = hw - 0.012, z = hd - 0.012, b = -hd + 0.06;
  for (const q of [[-x, b], [-x, z], [0, z], [x, z], [x, b]]) rod([q[0], h, q[1]], [q[0], y, q[1]], 0.006, CHROME, 1.05);
  tube([[-x, y, b], [-x, y, z], [x, y, z], [x, y, b]], 0.008, CHROME, 1.12);
  for (const s of [-1, 1]) { rod([s * 0.03, y, z], [s * 0.03, y, -0.02], 0.006, CHROME, 1.05); rod([s * 0.03, y + 0.004, 0.06], [s * 0.14, y + 0.004, 0.0], 0.005, CHROME, 1.05); rod([s * 0.03, y, z], [s * 0.03, y + 0.03, z], 0.011, '#1c1c1e', 1, SATIN, 8); }
}
const ADDED = Object.freeze({ 'induction galley': pansafe });

export const YACHT_FORMS = Object.freeze({ sunpad, jacuzzi, laid, charttable, captains, island, shipmodel, dumbwaiter, wetbar, tender, waterrack, liferaft });

/** Draws a form this file owns, or returns false. */
export function drawYachtForm(K, F, p) {
  const f = YACHT_FORMS[p.form] || DRESSED[`${p.form} ${p.dress}`];
  const add = ADDED[`${p.form} ${p.dress}`];
  if (add) add(kitOf(K, F, p));
  if (!f) return false;
  f(kitOf(K, F, p), null);
  return true;
}
