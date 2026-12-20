// GLASS · A CASINO'S PIECES in ROOM (client/shared/room-layout.js forms): a slot machine in a deco cabinet, a cashier's
// cage in bronze and marble, and a sports book's counter with its two odds boards on the wall behind it; and the
// patterned carpet a gaming floor is laid with (`decor.carpets`). Pure: batches, no GL.
//
// ⚠ IT'S ALL DATA. Nothing here names a building: a machine letters its row's `look.label` and takes its colours from
// `look.body` and `look.glow`, the cage and the book letter their `look.label`, and the odds board shows whatever the
// book's window says is on (plugins/bookie `room.boards`, the piece's `board.book`). A second game on THOMAS can stand
// these in any room.
//
// ⚠ WHAT MOVES ISN'T HERE. A machine's reels, its lever, the bulbs chasing round its topper, its meter and the coins in
// its tray are posed every frame by gl/room-slots.js from the server's last pull. Its numbers (SLOT) are that file's
// too, so the window and the lever's boss line up with what it draws: change one, change the other.
//
// The frame is the piece's (gl/room-kit.js frame): x across it (+x on your left as you face it), y up, z out of its
// front, metres.

import { MAT } from './ballpark-mesh.js';
import { legend, legendWidth } from '../../../../shared/legend-font.js';

const { GLOSS, METAL, SATIN, MATTE, LEATHER } = MAT;
// the codes gl/room-renderer.js reads for a light's own face (room-mesh.js GLOW, LAMP)
const GLOW = 40, LAMP = 42;
const BRASS = '#c9a14a', BRASS_DK = '#8a6a34', LACQUER = '#0e0c0d', MARBLE_BLACK = '#121012', VERDE = '#1f4a3a', WALNUT = '#4a2c1c';

// A SLOT MACHINE's cabinet, shared with gl/room-slots.js: the reel window (y0..y1, its drums' faces `z` in from the
// cabinet's front, `inset` from its sides), the meter's strip under it, and where the lever's boss stands on the right.
export const SLOT = Object.freeze({
  reel: { y0: 1.02, y1: 1.38, z: 0.093, inset: 0.1, gap: 0.02 },
  meter: { y0: 0.925, y1: 0.985 },
  deck: 0.9,
  topper: 1.82,
  lever: { x: 0.05, z: 0.3, y: 1.12 },
  // the coin tray at the door's foot: its floor's height, how far out of the cabinet's front it reaches (z0..z1), its
  // half width, and the height of the chute's mouth over it
  tray: { y: 0.15, z0: -0.01, z1: 0.11, hw: 0.2, chute: 0.27 },
});

const hx = (v, d) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : d);
// Letters at most `h` tall and no wider than `w`
const fit = (text, w, h) => Math.min(h, w * h / Math.max(1e-3, legendWidth(String(text).toUpperCase(), h)));
// Lettering on a piece's front at depth z, centred at x as seen from in front, y up, h tall.
function lettering(K, F, text, x, y, z, h, hex, emis = 0) {
  const n = F.N(0, 0, 1);
  legend({ plate: (ps, col, e) => K.quad(K.solid, ps.map(([a, b]) => F.P(x - a, b, z)), n, col, e > 0.5 ? GLOW : MATTE, null, true) }, String(text).toUpperCase(), 0, y, h, K.C(hex, emis ? 2 : 1), emis);
}
// A flat polygon on the piece's front plane at depth z, as a fan from its first point: [[x, y], ...]
function onFront(K, F, pts, z, col, mat, raw = false) {
  const n = F.N(0, 0, 1), P = ([x, y]) => F.P(x, y, z);
  for (let i = 1; i + 1 < pts.length; i++) K.quad(K.solid, [P(pts[0]), P(pts[i]), P(pts[i + 1]), P(pts[i + 1])], n, col, mat, null, raw);
}
// A fan of rays from (cx, cy) on the front plane at z, from angle a0 to a1 (radians, 0 is +x as drawn), r0..r1 out,
// every other ray in `b`
function rays(K, F, cx, cy, z, r0, r1, a0, a1, n, a, b, mat, raw) {
  for (let i = 0; i < n; i++) {
    const t0 = a0 + (a1 - a0) * i / n, t1 = a0 + (a1 - a0) * (i + 1) / n, tm = (t0 + t1) / 2;
    const at = (t, r) => [cx + Math.cos(t) * r, cy + Math.sin(t) * r];
    onFront(K, F, [at(t0, r0), at(t0, r1), at(tm, r1 * 1.03), at(t1, r1), at(t1, r0)], z, i % 2 ? b : a, mat, raw);
  }
}

// ── A SLOT MACHINE ──────────────────────────────────────────────────────────────────────────────────────────────
// A deco cabinet on a black marble plinth: lacquer in the machine's colour edged in brass, a door with a stepped brass
// ziggurat, a padded button deck, the meter's black glass, the reels behind a stepped brass bezel, the machine's lit
// glass with a sunburst behind its name, and a stepped crown over it. Its side panels carry a strip of its light.
function slotMachine(K, F, p, lamp) {
  const { P, pbox } = F, w = p.w, h = p.h, hw = w / 2, hd = p.d / 2;
  const body = hx(p.body, '#5a1020'), glow = hx(p.glow, '#ff4a8a'), gold = p.metal === 'gold' ? '#d8b04a' : BRASS;
  const lit = (k) => (lamp ? k : 0.8), G = lamp ? GLOW : MATTE;
  const R = SLOT.reel, ry0 = R.y0, ry1 = R.y1, top = SLOT.topper;
  // the plinth, black marble with a brass kick strip
  pbox(-hw, hw, 0, 0.1, -hd, hd, MARBLE_BLACK, 1, null, GLOSS);
  pbox(-hw - 0.005, hw + 0.005, 0.075, 0.1, hd - 0.01, hd + 0.006, gold, 1.08, null, METAL);
  // the carcass in the machine's lacquer, brass up its front corners, the light strip down each side
  pbox(-hw + 0.01, hw - 0.01, 0.1, top, -hd, hd - 0.03, body, 1, null, GLOSS);
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -hw : hw - 0.022, x1 = s < 0 ? -hw + 0.022 : hw;
    pbox(x0, x1, 0.1, top, hd - 0.05, hd, gold, 1.06, null, METAL);
    const xs = s < 0 ? -hw + 0.008 : hw - 0.008;
    pbox(s < 0 ? xs - 0.004 : xs, s < 0 ? xs : xs + 0.004, 0.24, top - 0.12, hd - 0.2, hd - 0.12, glow, lit(1.7), null, G);
  }
  // THE DOOR: black lacquer, brass-ruled, a stepped ziggurat in brass and the bill slot on the right
  pbox(-hw + 0.05, hw - 0.05, 0.12, 0.82, hd - 0.03, hd - 0.012, LACQUER, 1, null, GLOSS);
  for (const [x0, x1, y0, y1] of [[-hw + 0.05, hw - 0.05, 0.31, 0.322], [-hw + 0.05, hw - 0.05, 0.808, 0.82], [-hw + 0.05, -hw + 0.062, 0.31, 0.82], [hw - 0.062, hw - 0.05, 0.31, 0.82]]) pbox(x0, x1, y0, y1, hd - 0.012, hd - 0.006, gold, 1.05, null, METAL);
  // the coin tray: a brass dish out of the door's foot, and the chute's dark mouth over it
  const T = SLOT.tray;
  pbox(-T.hw, T.hw, T.y - 0.03, T.y, hd + T.z0, hd + T.z1, gold, 1.02, null, METAL);
  pbox(-T.hw, T.hw, T.y, T.y + 0.05, hd + T.z1 - 0.012, hd + T.z1, gold, 1.08, null, METAL);
  for (const s of [-1, 1]) pbox(s * T.hw - 0.006, s * T.hw + 0.006, T.y, T.y + 0.05, hd + T.z0, hd + T.z1, gold, 1.06, null, METAL);
  pbox(-T.hw * 0.7, T.hw * 0.7, T.y + 0.04, T.chute + 0.02, hd - 0.013, hd - 0.009, '#050405', 1, null, MATTE);
  pbox(-T.hw * 0.7 - 0.012, T.hw * 0.7 + 0.012, T.chute + 0.02, T.chute + 0.034, hd - 0.013, hd - 0.004, gold, 1.08, null, METAL);
  for (let i = 0; i < 4; i++) {
    const hwz = 0.19 - i * 0.042, y = 0.36 + i * 0.085;
    pbox(-hwz, hwz, y, y + 0.012, hd - 0.012, hd - 0.004, gold, 1.08, null, METAL);
    for (const s of [-1, 1]) pbox(s * hwz - 0.006, s * hwz + 0.006, y, y + 0.1, hd - 0.012, hd - 0.004, gold, 1.08, null, METAL);
  }
  // the sunburst's half disc at the top of the ziggurat
  rays(K, F, 0, 0.7, hd - 0.004, 0.015, 0.09, 0, Math.PI, 7, K.C(gold, 1.1), K.C('#5a4020', 1), METAL, false);
  pbox(-hw + 0.08, -hw + 0.17, 0.6, 0.72, hd - 0.012, hd + 0.01, '#2a2a2e', 1, null, SATIN);
  pbox(-hw + 0.095, -hw + 0.155, 0.66, 0.67, hd + 0.01, hd + 0.012, glow, lit(1.6), null, G);
  // THE DECK: a ledge out over the door with a leather roll along its front and four lit buttons on it
  const dk = SLOT.deck;
  pbox(-hw + 0.01, hw - 0.01, dk - 0.06, dk, hd - 0.04, hd + 0.13, LACQUER, 1, null, GLOSS);
  pbox(-hw + 0.01, hw - 0.01, dk - 0.065, dk - 0.055, hd + 0.12, hd + 0.135, gold, 1.06, null, METAL);
  K.rounded(...F.alongX(), -hw + 0.03, hw - 0.03, hd + 0.1, hd + 0.17, dk - 0.07, dk + 0.01, 0.03, '#2a0e12', 1, LEATHER);
  const BTN = ['#ffc23a', '#ffc23a', '#ff3a3a', '#3aff7a'];
  BTN.forEach((c, i) => { const x = hw - 0.1 - i * (w - 0.2) / 3.4; pbox(x - 0.035, x + 0.035, dk, dk + 0.018, hd + 0.02, hd + 0.07, c, lit(1.8), null, G); });
  // THE METER: black glass under the reels, lit from the pull by room-slots.js
  pbox(-hw + 0.06, hw - 0.06, SLOT.meter.y0 - 0.01, SLOT.meter.y1 + 0.01, hd - 0.035, hd - 0.02, '#050507', 1, null, GLOSS);
  // THE REELS: three drums behind the window, the window dark round them, a stepped brass bezel
  pbox(-hw + 0.04, hw - 0.04, ry0 - 0.06, ry1 + 0.06, hd - 0.12, hd - 0.06, '#0a0a0c', 1, null, MATTE);
  const rw = (w - R.inset * 2) / 3;
  for (let i = 0; i < 3; i++) {
    const x0 = -hw + R.inset + i * rw, x1 = x0 + rw - R.gap;
    pbox(x0, x1, ry0, ry1, hd - 0.12, hd - 0.1, lamp ? '#fbf4e4' : '#9a948a', lamp ? 1.3 : 1, null, G);
  }
  for (let st = 0; st < 2; st++) {
    const o = 0.02 + st * 0.022, z0 = hd - 0.06 + st * 0.012, z1 = z0 + 0.016;
    pbox(-hw + 0.035, hw - 0.035, ry1 + o - 0.02, ry1 + o + 0.002, z0, z1, gold, 1.06 + st * 0.03, null, METAL);
    pbox(-hw + 0.035, hw - 0.035, ry0 - o - 0.002, ry0 - o + 0.02, z0, z1, gold, 1.06 + st * 0.03, null, METAL);
  }
  for (const s of [-1, 1]) pbox(s < 0 ? -hw + 0.035 : hw - 0.055, s < 0 ? -hw + 0.055 : hw - 0.035, ry0 - 0.04, ry1 + 0.04, hd - 0.06, hd - 0.02, gold, 1.06, null, METAL);
  K.quad(K.glass, [P(-hw + 0.055, ry0 - 0.04, hd - 0.045), P(hw - 0.055, ry0 - 0.04, hd - 0.045), P(hw - 0.055, ry1 + 0.04, hd - 0.045), P(-hw + 0.055, ry1 + 0.04, hd - 0.045)], F.N(0, 0, 1), [0.82, 0.86, 0.9], GLOSS, null, true);
  // THE GLASS: the machine's own lit panel, a sunburst in its light behind its name
  const g0 = ry1 + 0.08, g1 = top - 0.05, gz = hd - 0.025, gc = (g0 + g1) / 2;
  pbox(-hw + 0.03, hw - 0.03, g0 - 0.01, g1 + 0.01, hd - 0.05, gz, LACQUER, 1, null, GLOSS);
  onFront(K, F, [[-hw + 0.045, g0], [hw - 0.045, g0], [hw - 0.045, g1], [-hw + 0.045, g1]], gz + 0.001, K.C(body, lamp ? 1.3 : 0.9), G, true);
  rays(K, F, 0, g0 + 0.01, gz + 0.002, 0.03, (g1 - g0) * 0.95, 0.12, Math.PI - 0.12, 11, K.C(glow, lit(1.5)), K.C(body, lamp ? 1.15 : 0.85), G, true);
  lettering(K, F, p.label || 'Slots', 0, gc, gz + 0.004, fit(p.label || 'Slots', w - 0.14, 0.09), '#fff6e0', lamp ? 1 : 0);
  pbox(-hw + 0.02, hw - 0.02, g1 + 0.01, top, -hd + 0.02, hd - 0.02, gold, 1.06, null, METAL);
  // THE CROWN: three steps, narrowing, their fronts lit, and a brass finial
  const steps = [[hw - 0.02, 0.09], [hw * 0.74, 0.07], [hw * 0.46, 0.06]];
  let y = top;
  for (const [sw, sh] of steps) {
    pbox(-sw, sw, y, y + sh, -hd + 0.04, hd - 0.05, LACQUER, 1, null, GLOSS);
    pbox(-sw + 0.012, sw - 0.012, y + 0.014, y + sh - 0.014, hd - 0.05, hd - 0.044, glow, lit(1.55), null, G);
    pbox(-sw - 0.004, sw + 0.004, y + sh - 0.008, y + sh, -hd + 0.035, hd - 0.04, gold, 1.08, null, METAL);
    y += sh;
  }
  const [fu, fv] = P(0, 0, 0);
  K.lathe(fu, fv, [[0.02, y], [0.02, y + 0.05], [0.035, y + 0.06], [0, y + 0.1]], gold, 1.1, 10, METAL);
  // the lever's boss and its mounting plate on the right side (-x: +x is on your left as you face a piece); the arm is room-slots.js's, so it can be pulled
  const L = SLOT.lever;
  pbox(-hw - 0.012, -hw, L.y - 0.08, L.y + 0.08, hd - L.z - 0.06, hd - L.z + 0.06, gold, 1.06, null, METAL);
  const [bu, bv] = P(-hw - L.x, 0, hd - L.z);
  K.lathe(bu, bv, [[0, L.y - 0.045], [0.045, L.y - 0.045], [0.05, L.y], [0.045, L.y + 0.045], [0, L.y + 0.045]], gold, 1.08, 12, METAL);
}

// ── A CASHIER'S CAGE ────────────────────────────────────────────────────────────────────────────────────────────────
// A counter in walnut between fluted brass pilasters under a verde marble top, a bronze screen over it of tall windows,
// each a grille of bars standing on a teller's tray with a gilt sunburst in its stepped head, and a lacquer fascia lit
// from under it. Behind the glass: a shelf of chip racks and a green banker's lamp at each window.
function cashCage(K, F, p, lamp) {
  const { P, pbox } = F, w = p.w, h = p.h, hw = w / 2, hd = p.d / 2;
  const n = Math.max(1, Math.round(w / 1.0)), cw = w / n, sill = 1.08, screenTop = h - 0.34, bronze = '#6a4a2a';
  // the counter
  pbox(-hw, hw, 0, 0.12, -hd + 0.1, hd - 0.02, MARBLE_BLACK, 1, null, GLOSS);
  pbox(-hw + 0.01, hw - 0.01, 0.12, sill - 0.04, 0.0, hd - 0.03, WALNUT, 1, { t: 'roomOak', c: WALNUT }, SATIN);
  for (let i = 0; i <= n; i++) {
    const x = -hw + i * cw;
    pbox(x - 0.04, x + 0.04, 0.12, sill - 0.04, hd - 0.04, hd + 0.005, BRASS, 1.05, null, METAL);
    for (const o of [-0.022, 0, 0.022]) pbox(x + o - 0.005, x + o + 0.005, 0.16, sill - 0.08, hd + 0.005, hd + 0.01, BRASS_DK, 1, null, METAL);
  }
  // a gilt lozenge on each bay of the counter's front
  for (let i = 0; i < n; i++) {
    const cx = -hw + (i + 0.5) * cw, cy = 0.6;
    onFront(K, F, [[cx, cy + 0.14], [cx + 0.09, cy], [cx, cy - 0.14], [cx - 0.09, cy]], hd - 0.025, K.C(BRASS, 1.1), METAL);
  }
  pbox(-hw - 0.02, hw + 0.02, sill - 0.04, sill, -hd, hd + 0.08, VERDE, 1, { t: 'roomMarble', c: VERDE }, GLOSS);
  pbox(-hw - 0.02, hw + 0.02, sill - 0.05, sill - 0.04, hd + 0.06, hd + 0.08, BRASS, 1.05, null, METAL);
  // the inside shelf; no back panel, so the cashier standing behind is seen through the glass
  pbox(-hw + 0.04, hw - 0.04, 0.92, 0.96, -hd + 0.04, hd - 0.3, WALNUT, 1, null, SATIN);
  // the screen: bronze mullions, a head rail, and the windows between
  const sz = hd - 0.14;
  for (let i = 0; i <= n; i++) { const x = -hw + i * cw; pbox(x - 0.05, x + 0.05, sill, screenTop, sz - 0.04, sz + 0.04, bronze, 1, null, METAL); }
  pbox(-hw, hw, screenTop - 0.06, screenTop, sz - 0.05, sz + 0.05, bronze, 1, null, METAL);
  const CHIP = ['#c8202a', '#1a1a1e', '#2a6ad8', '#1d7a3a', '#e8e0cc'];
  for (let i = 0; i < n; i++) {
    const x0 = -hw + i * cw + 0.05, x1 = x0 + cw - 0.1, cx = (x0 + x1) / 2, ww = x1 - x0;
    const slot = sill + 0.2, arch = screenTop - 0.42;
    // the teller's tray: a brass dish through the screen's foot, open over it
    pbox(cx - 0.2, cx + 0.2, sill, sill + 0.025, sz - 0.18, sz + 0.12, '#b08a40', 1.08, null, METAL);
    pbox(x0, x1, slot - 0.03, slot, sz - 0.03, sz + 0.03, bronze, 1, null, METAL);
    // the grille: bars, with a stepped deco crossbar a third of the way up
    const bars = Math.max(5, Math.round(ww / 0.085));
    for (let b = 1; b < bars; b++) { const x = x0 + b * ww / bars; pbox(x - 0.007, x + 0.007, slot, arch, sz - 0.008, sz + 0.008, BRASS_DK, 1.02, null, METAL); }
    const yc = slot + (arch - slot) * 0.36;
    for (const [k, dy] of [[0.5, 0], [0.32, 0.05], [0.16, 0.1]]) pbox(cx - ww * k, cx + ww * k, yc + dy, yc + dy + 0.016, sz - 0.012, sz + 0.012, BRASS, 1.06, null, METAL);
    K.quad(K.glass, [P(x0, slot, sz - 0.03), P(x1, slot, sz - 0.03), P(x1, screenTop - 0.06, sz - 0.03), P(x0, screenTop - 0.06, sz - 0.03)], F.N(0, 0, 1), [0.84, 0.88, 0.86], GLOSS, null, true);
    // the head: a stepped arch of bronze and a gilt sunburst in the lunette it leaves
    // the opening narrows in two steps over the arch's springing, then the head closes it
    pbox(x0, x1, arch + 0.26, screenTop - 0.06, sz - 0.02, sz + 0.02, bronze, 1, null, METAL);
    for (const s of [-1, 1]) for (const [k, y0] of [[0.42, arch + 0.06], [0.3, arch + 0.16]]) {
      const inner = cx + s * ww * k, outer = s < 0 ? x0 : x1;
      pbox(Math.min(inner, outer), Math.max(inner, outer), y0, screenTop - 0.06, sz - 0.02, sz + 0.02, bronze, 1, null, METAL);
    }
    rays(K, F, cx, arch, sz + 0.022, 0.03, ww * 0.26, 0.05, Math.PI - 0.05, 9, K.C(BRASS, 1.15), K.C('#3a2a18', 1), METAL, false);
    // behind it: a rack of chips on the shelf and the banker's lamp
    for (let c = 0; c < 5; c++) {
      const [ru, rv] = P(cx - 0.16 + c * 0.08, 0, -hd + 0.2);
      K.lathe(ru, rv, [[0, 0.96], [0.019, 0.96], [0.019, 1.0 + (c % 3) * 0.02], [0, 1.0 + (c % 3) * 0.02]], CHIP[c], 1.05, 10, GLOSS);
    }
    const [lu, lv] = P(cx + 0.24, 0, -hd + 0.18);
    K.lathe(lu, lv, [[0.05, 0.96], [0.05, 0.975], [0.008, 0.985], [0.008, 1.24], [0, 1.24]], BRASS, 1.06, 10, METAL);
    pbox(cx + 0.14, cx + 0.34, 1.22, 1.28, -hd + 0.12, -hd + 0.24, '#1d6a3a', lamp ? 1.35 : 0.9, null, lamp ? GLOW : GLOSS);
    if (lamp) pbox(cx + 0.15, cx + 0.33, 1.212, 1.22, -hd + 0.13, -hd + 0.23, '#fff0c8', 1.9, null, LAMP);
  }
  // the fascia: lacquer between gilt rules, lit along its foot; the words are a sign painted over it (panels/room-stadium.js)
  pbox(-hw - 0.04, hw + 0.04, screenTop, h, -hd, hd - 0.02, LACQUER, 1, null, GLOSS);
  for (const y of [screenTop + 0.01, h - 0.025]) pbox(-hw - 0.045, hw + 0.045, y, y + 0.015, hd - 0.02, hd - 0.005, BRASS, 1.08, null, METAL);
  if (lamp) pbox(-hw + 0.05, hw - 0.05, screenTop - 0.015, screenTop - 0.005, sz - 0.04, sz + 0.06, '#fff0d0', 1.8, null, LAMP);
}

// ── A SPORTS BOOK ───────────────────────────────────────────────────────────────────────────────────────────────────
// The counter you bet at: walnut reeded in brass under a black marble top, a low glass screen on brass posts, two lit
// writing stations; and on the wall behind and over it, either side of the room's set (a TV is its own piece, hung
// between them, BOOK_TV wide), two odds boards in brass frames: THE LINE, each game on the air with both prices and
// records, and the book's own, open or shut and its limits. A gilt stepped cornice runs over all three. The boards are
// in the room's mesh, which is built again when the book's board changes (a few times a game).
export const BOOK_TV = 3.1;
// How far behind the counter's back the wall is: the bookie stands between (roomstage posts him d/2 + 0.5 behind the
// counter's middle), so the counter's spot is this far off the back wall and the boards hang on the wall itself
export const BOOK_WALL = 1.05;
const BOARD_ROWS = 4;
function sportsBook(K, F, p, lamp) {
  const { P, pbox } = F, w = p.w, h = p.h, hw = w / 2, hd = p.d / 2;
  // the counter
  pbox(-hw, hw, 0, 0.1, -hd, hd - 0.04, MARBLE_BLACK, 1, null, GLOSS);
  pbox(-hw + 0.02, hw - 0.02, 0.1, h - 0.05, -hd + 0.3, hd - 0.04, WALNUT, 1, { t: 'roomOak', c: WALNUT }, SATIN);
  for (let y = 0.2; y < h - 0.12; y += 0.09) pbox(-hw + 0.02, hw - 0.02, y, y + 0.012, hd - 0.04, hd - 0.03, BRASS, 1.05, null, METAL);
  for (const s of [-1, 1]) {
    // rounded ends in brass
    const [u, v] = P(s * (hw - 0.02), 0, hd - 0.2);
    K.lathe(u, v, [[0.16, 0.1], [0.16, h - 0.05], [0, h - 0.05]], WALNUT, 1, 14, SATIN);
    K.lathe(u, v, [[0.165, 0.5], [0.165, 0.52], [0, 0.52]], BRASS, 1.06, 14, METAL);
  }
  pbox(-hw - 0.06, hw + 0.06, h - 0.05, h, -hd + 0.25, hd + 0.06, MARBLE_BLACK, 1, { t: 'roomMarble', c: '#1a1618' }, GLOSS);
  pbox(-hw - 0.06, hw + 0.06, h - 0.06, h - 0.05, hd + 0.04, hd + 0.06, BRASS, 1.06, null, METAL);
  // the sneeze screen and its posts
  for (let i = 0; i <= 4; i++) {
    const x = -hw + 0.1 + i * (w - 0.2) / 4, [u, v] = P(x, 0, hd - 0.25);
    K.lathe(u, v, [[0.018, h], [0.018, h + 0.4], [0.026, h + 0.42], [0, h + 0.44]], BRASS, 1.08, 10, METAL);
  }
  K.quad(K.glass, [P(-hw + 0.1, h + 0.02, hd - 0.25), P(hw - 0.1, h + 0.02, hd - 0.25), P(hw - 0.1, h + 0.4, hd - 0.25), P(-hw + 0.1, h + 0.4, hd - 0.25)], F.N(0, 0, 1), [0.86, 0.9, 0.9], GLOSS, null, true);
  // the writing stations: a slip box and a lit pad either side of the middle
  for (const s of [-1, 1]) {
    const x = s * hw * 0.5;
    pbox(x - 0.22, x + 0.22, h, h + 0.012, hd - 0.18, hd - 0.02, '#e8e0cc', 1, null, MATTE);
    pbox(x - 0.24, x + 0.24, h, h + 0.006, hd - 0.2, hd, '#2a1a12', 1, null, LEATHER);
    pbox(x + 0.26, x + 0.38, h, h + 0.09, hd - 0.18, hd - 0.08, BRASS, 1.05, null, METAL);
    pbox(x - 0.2, x + 0.2, h + 0.012, h + 0.016, hd - 0.16, hd - 0.04, lamp ? '#fff4d8' : '#c8c0b0', lamp ? 1.25 : 1, null, lamp ? GLOW : MATTE);
  }
  // THE WALL BEHIND: the boards either side of the set, and the cornice over the three
  const roof = Number(K.L?.spec?.h) || 4.5, z = -hd - BOOK_WALL + 0.02;
  const y0 = Math.max(h + 1.0, 2.3), y1 = Math.min(roof - 0.5, y0 + 1.6);
  if (y1 - y0 < 0.8) return;
  const bw = 1.7, gap = BOOK_TV / 2 + 0.16, bx = gap + bw / 2;
  const bk = p.board?.book || null;
  board(K, F, bx, y0, y1, z, bw, lamp, 'The Line', lineRows(bk));
  board(K, F, -bx, y0, y1, z, bw, lamp, p.label || 'The Book', bookRows(bk));
  // the cornice: three steps of lacquer and gilt over the boards and the set, a gilt fan at its middle
  const cw = bx + bw / 2 + 0.08;
  let cy = y1 + 0.08;
  for (const [k, ch] of [[1, 0.1], [0.82, 0.08], [0.5, 0.08]]) {
    if (cy + ch > roof - 0.05) break;
    pbox(-cw * k, cw * k, cy, cy + ch, z - 0.02, z + 0.1 - (1 - k) * 0.04, LACQUER, 1, null, GLOSS);
    pbox(-cw * k - 0.005, cw * k + 0.005, cy + ch - 0.014, cy + ch, z - 0.02, z + 0.104 - (1 - k) * 0.04, BRASS, 1.08, null, METAL);
    cy += ch;
  }
  if (lamp) pbox(-cw + 0.05, cw - 0.05, y1 + 0.06, y1 + 0.075, z + 0.06, z + 0.1, '#ffe2b0', 1.8, null, LAMP);
}
// The rows of THE LINE: each game on the air, both sides with their records and prices; a shut book struck through
function lineRows(bk) {
  if (!bk?.by) return [{ text: 'Back soon', dim: true }];
  const games = (bk.games || []).slice(0, BOARD_ROWS);
  if (!games.length) return [{ text: 'Nothing on', dim: true }];
  const club = (n) => String(n || '').trim().split(/\s+/).pop().slice(0, 10);
  const price = (o) => (Number.isFinite(o) ? o.toFixed(2) : '--');
  return games.map((g) => ({ away: `${club(g.away)} ${price(g.awayOdds)}`, home: `${club(g.home)} ${price(g.homeOdds)}`, sport: g.sport === 'hockey' ? 'Puck' : 'Ball', open: !!g.open }));
}
// The rows of the book's own board: who's at the window, whether it's taking money, and its limits
function bookRows(bk) {
  if (!bk?.by) return [{ text: 'Window shut', dim: true }];
  const open = (bk.games || []).some((g) => g.open);
  return [
    { text: String(bk.by).split(/\s+/)[0], tone: 'gold' },
    { text: open ? 'Taking bets' : 'Book shut', tone: open ? 'green' : 'red' },
    { text: `Min ${bk.min ?? 5}  Max ${bk.max ?? 2000}`, dim: true },
    { text: 'Ask for odds', dim: true },
  ];
}
// An odds board: a brass frame, black glass, a lit header in the book's red, and its rows in amber
function board(K, F, x, y0, y1, z, bw, lamp, head, rows) {
  const { pbox } = F, hw = bw / 2, G = lamp ? GLOW : MATTE;
  pbox(x - hw - 0.04, x + hw + 0.04, y0 - 0.04, y1 + 0.04, z - 0.02, z + 0.04, BRASS, 1.06, null, METAL);
  pbox(x - hw, x + hw, y0, y1, z + 0.04, z + 0.055, '#060608', 1, null, GLOSS);
  const H = y1 - y0, hh = Math.min(0.26, H * 0.18), face = z + 0.058;
  pbox(x - hw + 0.03, x + hw - 0.03, y1 - hh - 0.03, y1 - 0.03, z + 0.055, z + 0.057, '#6a0e1a', lamp ? 1.4 : 1, null, G);
  lettering(K, F, head, x, y1 - 0.03 - hh / 2, face + 0.002, fit(head, bw - 0.2, hh * 0.62), '#ffe8b0', lamp ? 1 : 0);
  const top = y1 - hh - 0.08, row = (top - y0 - 0.06) / BOARD_ROWS, th = Math.min(0.1, row * 0.42);
  const AMBER = '#ffb43a', DIM = '#7a5a2a', TONE = { gold: '#ffd27a', green: '#5aff8a', red: '#ff5a4a' };
  rows.slice(0, BOARD_ROWS).forEach((r, i) => {
    const yy = top - row * (i + 0.5);
    if (r.text) { lettering(K, F, r.text, x, yy, face, fit(r.text, bw - 0.16, th * 1.15), r.dim ? DIM : TONE[r.tone] || AMBER, lamp && !r.dim ? 1 : 0); return; }
    // a game: the away side over the home side, its sport's tag in the margin
    const col = r.open ? AMBER : DIM, half = th * 0.85;
    lettering(K, F, r.away, x + 0.08, yy + half * 0.7, face, fit(r.away, bw - 0.36, half), col, lamp && r.open ? 1 : 0);
    lettering(K, F, r.home, x + 0.08, yy - half * 0.7, face, fit(r.home, bw - 0.36, half), col, lamp && r.open ? 1 : 0);
    lettering(K, F, r.sport, x + hw - 0.13, yy, face, fit(r.sport, 0.18, half * 0.7), '#c86a2a', 0);
    if (!r.open) pbox(x - hw + 0.08, x + hw - 0.08, yy - 0.006, yy + 0.006, face, face + 0.003, '#8a3a2a', 1, null, MATTE);
    if (i < rows.length - 1) pbox(x - hw + 0.06, x + hw - 0.06, yy - row / 2 - 0.002, yy - row / 2 + 0.002, face - 0.001, face, '#2a2a2e', 1, null, MATTE);
  });
}

// Called from room-mesh.js drawPiece with the piece's own frame; true when it drew the piece.
export function drawCasinoForm(K, F, p) {
  const lamp = K.lampOn !== false;
  switch (p.form) {
    case 'slots': slotMachine(K, F, p, lamp); return true;
    case 'cashcage': cashCage(K, F, p, lamp); return true;
    case 'sportsbook': sportsBook(K, F, p, lamp); return true;
  }
  return false;
}

// ── THE CARPET ──────────────────────────────────────────────────────────────────────────────────────────────────────
// `decor.carpets`: [{ rect: [u0, u1, v0, v1], border?: '#rrggbb' }], each a field of the deco carpet bound in a dark
// band with a gilt line, laid a few millimetres over the floor. The pattern is one tile (paintDecoCarpet), repeated
// every CARPET_M metres.
export const CARPET_M = 1.6;
export function drawCasinoDecor(K, L, dc) {
  for (const c of dc.carpets || []) {
    const r = Array.isArray(c?.rect) && c.rect.length === 4 && c.rect.every(Number.isFinite) ? c.rect : null;
    if (!r) continue;
    const [u0, u1, v0, v1] = [Math.min(r[0], r[1]), Math.max(r[0], r[1]), Math.min(r[2], r[3]), Math.max(r[2], r[3])];
    if (u1 - u0 < 0.4 || v1 - v0 < 0.4) continue;
    const y = 0.006, lay = (a0, a1, b0, b1, yy, tex, col, surf) => {
      const ps = [[a0, b0, yy], [a1, b0, yy], [a1, b1, yy], [a0, b1, yy]];
      K.quad(tex ? K.TB('roomDecoCarpet') : K.solid, ps, [0, 1, 0], col, surf, tex ? ps.map((q) => [q[0] / CARPET_M, q[1] / CARPET_M]) : null);
    };
    const b = 0.14, dark = K.C(hx(c.border, '#1a0a0e'), 1), gold = K.C(BRASS, 1.05);
    lay(u0 + b, u1 - b, v0 + b, v1 - b, y, true, K.C('#ffffff', 1), MAT.CLOTH);
    for (const [a0, a1, b0, b1] of [[u0, u1, v0, v0 + b], [u0, u1, v1 - b, v1], [u0, u0 + b, v0 + b, v1 - b], [u1 - b, u1, v0 + b, v1 - b]]) lay(a0, a1, b0, b1, y, false, dark, MAT.CLOTH);
    const g = 0.018, gi = 0.05;
    for (const [a0, a1, b0, b1] of [[u0 + gi, u1 - gi, v0 + gi, v0 + gi + g], [u0 + gi, u1 - gi, v1 - gi - g, v1 - gi], [u0 + gi, u0 + gi + g, v0 + gi, v1 - gi], [u1 - gi - g, u1 - gi, v0 + gi, v1 - gi]]) lay(a0, a1, b0, b1, y + 0.001, false, gold, METAL);
    // its edge, so it reads as something laid on the floor and not painted on it
    const side = (a, c2, n) => K.quad(K.solid, [[a[0], a[1], 0.001], [c2[0], c2[1], 0.001], [c2[0], c2[1], y], [a[0], a[1], y]], n, dark, MAT.CLOTH);
    side([u0, v0], [u1, v0], K.nrmOf(0, 0, -1)); side([u1, v1], [u0, v1], K.nrmOf(0, 0, 1));
    side([u1, v0], [u1, v1], K.nrmOf(1, 0, 0)); side([u0, v1], [u0, v0], K.nrmOf(-1, 0, 0));
  }
}

// The carpet's tile: an oxblood field with a lattice of gilt-edged fans in black and teal, a small gold lozenge
// where four meet. It tiles: everything that crosses an edge is drawn again on the other side.
export function paintDecoCarpet(doc) {
  const N = 512, c = doc.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  g.fillStyle = '#5a0f1c'; g.fillRect(0, 0, N, N);
  // a faint pile: rows of darker and lighter flecks
  let s = 0x51ed;
  const r = () => { s = (s * 1103515245 + 12345) >>> 0; return (s >>> 8) / 16777216; };
  for (let i = 0; i < 9000; i++) { g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.10)' : 'rgba(255,190,170,0.06)'; g.fillRect(r() * N, r() * N, 2, 2); }
  const wrap = (fn) => { for (const ox of [-N, 0, N]) for (const oy of [-N, 0, N]) { g.save(); g.translate(ox, oy); fn(); g.restore(); } };
  // the fans: a half-disc of rays opening upward, on a grid offset every other row
  const fan = (cx, cy, R) => {
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a0 = Math.PI + Math.PI * i / n, a1 = Math.PI + Math.PI * (i + 1) / n;
      g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R, a0, a1); g.closePath();
      g.fillStyle = i % 2 ? '#0e0a0c' : '#1d4a44'; g.fill();
    }
    g.lineWidth = 5; g.strokeStyle = '#c9a14a';
    g.beginPath(); g.arc(cx, cy, R, Math.PI, Math.PI * 2); g.stroke();
    g.lineWidth = 2;
    g.beginPath(); g.arc(cx, cy, R * 0.62, Math.PI, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(cx, cy, R * 0.18, Math.PI, Math.PI * 2); g.fillStyle = '#c9a14a'; g.fill();
  };
  const R = N / 4.4;
  wrap(() => {
    for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) {
      const cx = col * N / 2 + (row % 2 ? N / 4 : 0), cy = row * N / 2 + N / 4 + R * 0.5;
      fan(cx, cy, R);
    }
  });
  // the lozenges between the fans, and a thin gilt lattice through them
  wrap(() => {
    g.strokeStyle = 'rgba(201,161,74,0.55)'; g.lineWidth = 2;
    for (let k = -2; k <= 4; k++) { g.beginPath(); g.moveTo(k * N / 2, 0); g.lineTo(k * N / 2 + N, N); g.stroke(); g.beginPath(); g.moveTo(k * N / 2 + N, 0); g.lineTo(k * N / 2, N); g.stroke(); }
    for (let row = 0; row < 3; row++) for (let col = 0; col < 3; col++) {
      const cx = col * N / 2 + (row % 2 ? 0 : N / 4), cy = row * N / 2;
      g.beginPath(); g.moveTo(cx, cy - 16); g.lineTo(cx + 11, cy); g.lineTo(cx, cy + 16); g.lineTo(cx - 11, cy); g.closePath();
      g.fillStyle = '#e0b85a'; g.fill();
    }
  });
  return c;
}
