// WHAT MOVES IN BLACKDAMP (docs/proposals/blackdamp.md): the steam engine's spokes, crank, rod and governor, the reels on the
// receivers, the ink and the arms on the pen board, the cloak set's rotor and the big stop lever. The rest of each piece is in
// the room's own mesh (gl/room-steam.js, gl/room-wireless.js), and everything here is laid out off the numbers those two export,
// so the two can't come apart. Pure: batches in the room's frame, no GL. panels/works-live.js decides when.
import { MAT, createBatch, vtx, lin } from './ballpark-mesh.js';
import { ENGINE, STOP } from './room-steam.js';
import { bankPlan, penPlan, rotorOf, PEN_BAR } from './room-wireless.js';

const { METAL, SATIN, GLOSS, MATTE } = MAT, TAU = Math.PI * 2, RAD = Math.PI / 180;
const STEEL = '#b4bbc0', BRASS = '#c9a24a', COPPER = '#c0703a', DARK = '#26282a', RED = '#b3281c', INK = '#1d2440', TAPE = '#4a2f22', GREEN = '#4a5a50';
export const LIVE_FORMS = new Set(['steamengine', 'receivers', 'penboard', 'cloakset', 'valvewall']);
export const hasWorks = (placed) => !!placed?.some((p) => LIVE_FORMS.has(p.form));

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };

function kit(L, p, b) {
  const t = (p.turn || 0) * RAD, fu = Math.sin(t), fv = -Math.cos(t), y0 = p.y0 || 0;
  const at = ([x, y, z]) => L.world(p.u - fv * x + fu * z, p.v + fu * x + fv * z, y0 + y), o = L.world(p.u, p.v, y0);
  const nr = (n) => unit(L.world(p.u - fv * n[0] + fu * n[2], p.v + fu * n[0] + fv * n[2], y0 + n[1]).map((x, i) => x - o[i]));
  const cols = new Map(), col = (hex, k) => { const key = hex + k; let c = cols.get(key); if (!c) cols.set(key, c = lin(hex).map((q) => q * k)); return c; };
  const put = (ps, n, hex, k = 1, surf = METAL) => { const P = ps.map(at), N = nr(n), c = col(hex, k); for (const i of [0, 1, 2, 0, 2, 3]) vtx(b, P[i], N, [0, 0], c, surf); };
  // a round bar from a to b, and its end
  const rod = (a, e, r, hex, k = 1, surf = METAL, n = 6) => {
    const d = unit(e.map((x, i) => x - a[i])), u = unit(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), v = cross(d, u);
    const ring = (q, g) => q.map((x, i) => x + (u[i] * Math.cos(g) + v[i] * Math.sin(g)) * r);
    for (let i = 0; i < n; i++) { const g = i / n * TAU, h = (i + 1) / n * TAU, m = (g + h) / 2; put([ring(a, g), ring(a, h), ring(e, h), ring(e, g)], u.map((x, j) => x * Math.cos(m) + v[j] * Math.sin(m)), hex, k, surf); }
    for (let i = 1; i + 1 < n; i++) put([ring(e, 0), ring(e, i / n * TAU), ring(e, (i + 1) / n * TAU), ring(e, 0)], d, hex, k, surf);
  };
  const ball = (c, r, hex, k = 1, surf = METAL, n = 10) => { for (let i = 0; i < n / 2; i++) for (let j = 0; j < n; j++) { const q = (a, g) => [c[0] + Math.sin(a) * Math.cos(g) * r, c[1] + Math.cos(a) * r, c[2] + Math.sin(a) * Math.sin(g) * r], a = i / (n / 2) * Math.PI, a1 = (i + 1) / (n / 2) * Math.PI, g = j / n * TAU, g1 = (j + 1) / n * TAU, am = (a + a1) / 2, gm = (g + g1) / 2; put([q(a, g), q(a, g1), q(a1, g1), q(a1, g)], [Math.sin(am) * Math.cos(gm), Math.cos(am), Math.sin(am) * Math.sin(gm)], hex, k, surf); } };
  const disc = (x, y, z, r, hex, k = 1, surf = METAL, n = 14) => { for (let i = 0; i < n; i++) { const g = i / n * TAU, h = (i + 1) / n * TAU; put([[x, y, z], [x + Math.cos(g) * r, y + Math.sin(g) * r, z], [x + Math.cos(h) * r, y + Math.sin(h) * r, z], [x, y, z]], [0, 0, 1], hex, k, surf); } };
  // a flat bar in the wall's plane from (x0, y0) to (x1, y1), `w` wide at each end, facing out at z
  const bar = (x0, yy0, x1, yy1, w0, w1, z, hex, k = 1, surf = METAL) => { const l = Math.hypot(x1 - x0, yy1 - yy0) || 1, nx = -(yy1 - yy0) / l / 2, ny = (x1 - x0) / l / 2; put([[x0 - nx * w0, yy0 - ny * w0, z], [x0 + nx * w0, yy0 + ny * w0, z], [x1 + nx * w1, yy1 + ny * w1, z], [x1 - nx * w1, yy1 - ny * w1, z]], [0, 0, 1], hex, k, surf); };
  return { put, rod, ball, disc, bar };
}

// ── the engine ── `g` how far round the crank is, `run` 0..1 how fast it's going (the governor's arms)
function engine(K, g, run) {
  const E = ENGINE, [cx, cy] = E.crank, F = E.fly, zc = 0.12, zf = (F.z0 + F.z1) / 2, pin = [cx + Math.cos(g) * E.throw, cy + Math.sin(g) * E.throw];
  // six spokes with a waist in them, and the hub
  for (let i = 0; i < 6; i++) { const a = g + i / 6 * TAU, P = (r, z) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r, z]; K.rod(P(0.1, zf), P(F.r - 0.11, zf), 0.034, GREEN, 1.1, SATIN, 7); K.rod(P(F.r - 0.2, zf), P(F.r - 0.11, zf), 0.05, GREEN, 1, SATIN, 7); }
  K.rod([cx, cy, F.z0 - 0.03], [cx, cy, F.z1 + 0.03], 0.13, GREEN, 1, SATIN, 14);
  // one bright patch on the rim where a hand has worn it, so you can count it round
  { const a = g + 0.52, w = 0.09, q = (e, z) => [cx + Math.cos(e) * (F.r + 0.0095), cy + Math.sin(e) * (F.r + 0.0095), z]; K.put([q(a - w, F.z0 + 0.01), q(a + w, F.z0 + 0.01), q(a + w, F.z0 + 0.045), q(a - w, F.z0 + 0.045)], [Math.cos(a), Math.sin(a), 0], STEEL, 1.3); }
  // the crank: its web, the weight on the other side, the pin, and the big end in brass
  for (const z of [zc - 0.1, zc + 0.1]) { K.rod([cx - Math.cos(g) * 0.12, cy - Math.sin(g) * 0.12, z], [...pin, z], 0.052, STEEL, 0.95, METAL, 8); for (const s of [-0.5, 0, 0.5]) K.rod([cx - Math.cos(g + s) * 0.1, cy - Math.sin(g + s) * 0.1, z], [cx - Math.cos(g + s) * 0.27, cy - Math.sin(g + s) * 0.27, z], 0.062, STEEL, 0.85, METAL, 8); }
  K.rod([...pin, zc - 0.15], [...pin, zc + 0.15], 0.042, STEEL, 1.2, METAL, 10); K.rod([...pin, zc - 0.05], [...pin, zc + 0.05], 0.085, BRASS, 1, METAL, 12);
  // the rod back to the crosshead in its guides, and the piston rod on into the cylinder
  const dy = pin[1] - cy, xh = pin[0] - Math.sqrt(E.rod * E.rod - dy * dy);
  K.rod([...pin, zc], [xh, cy, zc], 0.036, STEEL, 1.15, METAL, 8); K.rod([xh - 0.09, cy, zc], [xh + 0.07, cy, zc], 0.09, BRASS, 0.9, METAL, 10); K.rod([E.cyl[1] - 0.02, cy, zc], [xh, cy, zc], 0.028, STEEL, 1.35, METAL, 8);
  // the valve's rod on its eccentric, a quarter of a turn ahead of it
  { const e = g + 1.75, x = cx + Math.cos(e) * E.slide, y = cy + Math.sin(e) * E.slide; K.rod([x, y, zc + 0.24], [E.cyl[1] + 0.12, cy + 0.33, zc + 0.1], 0.016, STEEL, 1.1, METAL, 6); K.rod([cx + Math.cos(e) * E.slide * 0.5, cy + Math.sin(e) * E.slide * 0.5, zc + 0.21], [cx + Math.cos(e) * E.slide * 0.5, cy + Math.sin(e) * E.slide * 0.5, zc + 0.27], 0.15, BRASS, 0.8, METAL, 16); K.rod([E.cyl[1] - 0.1, cy + 0.33, zc + 0.1], [E.cyl[1] + 0.14 + Math.cos(e) * 0.05, cy + 0.33, zc + 0.1], 0.016, STEEL, 1.2, METAL, 6); }
  // the governor: two balls that fly out further the faster it goes
  { const [x, y, z] = E.gov, a = g * 2.4, out = (18 + 34 * run) * RAD, l = 0.3; K.rod([x, y - 0.3, z], [x, y + 0.03, z], 0.014, STEEL, 1.1, METAL, 6); K.ball([x, y + 0.05, z], 0.026, BRASS, 1.1, METAL, 8);
    for (const s of [0, Math.PI]) { const r = Math.sin(out) * l, b = [x + Math.cos(a + s) * r, y - Math.cos(out) * l, z + Math.sin(a + s) * r], m = b.map((q, i) => (q + [x, y, z][i]) / 2); K.rod([x, y, z], b, 0.009, STEEL, 1.1, METAL, 5); K.ball(b, 0.056, BRASS, 1.2, METAL, 10); K.rod(m, [x, y - 0.3 + 0.12 * run, z], 0.007, STEEL, 1, METAL, 4); } }
}

// ── the reels ── the tape packed on each, its three windows, and the clip on its hub
function reels(K, p, at) {
  for (const r of bankPlan(p).reels) {
    const g = at * (0.75 + 0.5 * ((r.s * 0.618) % 1)) + r.s, z = r.z + 0.012;
    for (let i = 0; i < 3; i++) { const a = g + i / 3 * TAU, q = (e, m) => [r.x + Math.cos(a + e) * r.r * m, r.y + Math.sin(a + e) * r.r * m, z]; K.put([q(-0.42, 0.36), q(0.42, 0.36), q(0.36, 0.8), q(-0.36, 0.8)], [0, 0, 1], TAPE, 0.7, GLOSS); }
    const w = [Math.cos(g), Math.sin(g)]; K.bar(r.x - w[0] * r.r * 0.2, r.y - w[1] * r.r * 0.2, r.x + w[0] * r.r * 0.2, r.y + w[1] * r.r * 0.2, r.r * 0.09, r.r * 0.09, z + 0.004, BRASS, 1.25);
  }
}

// ── the pens ── one line of ink a strip, newest at the nib and running down with the paper, off `P.trace(i, s)`: where pen
// `i` stood `s` seconds ago, 0 the left edge and 1 the right
const NIB = PEN_BAR - 0.155, SPEED = 0.024, STEPS = 30;
export const PEN_SECONDS = NIB / SPEED;   // how long ago the bottom of the paper was
function pens(K, p, P) {
  const B = penPlan(p), z = B.z + 0.003;
  B.strips.forEach((q, i) => {
    const n = B.penOf(i), w = q.x1 - q.x0, X = (v) => q.x0 + w * (0.06 + 0.88 * v), y = q.y0 + NIB;
    let x0 = X(P.trace(n, 0)), yy = y;
    const nib = x0;
    for (let k = 1; k <= STEPS; k++) { const s = k / STEPS * PEN_SECONDS, x1 = X(P.trace(n, s)), y1 = y - s * SPEED, l = Math.hypot(x1 - x0, y1 - yy) || 1, nx = (y1 - yy) / l * 0.0036, ny = -(x1 - x0) / l * 0.0036; K.put([[x0 - nx, yy - ny, z], [x0 + nx, yy + ny, z], [x1 + nx, y1 + ny, z], [x1 - nx, y1 - ny, z]], [0, 0, 1], INK, 1, MATTE); x0 = x1; yy = y1; }
    // its arm, from the coil on the bar to the nib, and the drop of ink on it
    const cx = (q.x0 + q.x1) / 2, h = [cx, q.y0 + PEN_BAR, z + 0.066]; K.rod(h, [nib, y + 0.02, z + 0.024], 0.0032, STEEL, 1.2, METAL, 4); K.rod([nib, y + 0.02, z + 0.024], [nib, y, z], 0.0028, STEEL, 1.2, METAL, 4); K.ball([nib, y + 0.022, z + 0.026], 0.0075, INK, 1.4, GLOSS, 6);
  });
}

// ── the rotor ── a copper wheel going far too fast to see: a disc with a ghost of its spokes in it, and real spokes as it slows
function rotor(K, p, g, run) {
  const R = rotorOf(p), z = p.d / 2 - 0.39, n = 5, thin = 0.05;
  for (const e of [-1, 1]) { const S = 28; for (let i = 0; i < S; i++) { const a = i / S * TAU, b = (i + 1) / S * TAU, q = (r, t) => [e * thin, R.y + Math.sin(t) * r, z + Math.cos(t) * r], sp = 0.5 + 0.5 * Math.cos((a - g) * n), k = run > 0.5 ? 0.62 + 0.1 * sp : 0.4 + 0.6 * (sp > 0.6 ? 1 : 0); K.put([q(0.06, a), q(0.06, b), q(R.r * 0.86, b), q(R.r * 0.86, a)], [e, 0, 0], COPPER, k, METAL); K.put([q(R.r * 0.86, a), q(R.r * 0.86, b), q(R.r, b), q(R.r, a)], [e, 0, 0], COPPER, 1.25, METAL); } }
  for (let i = 0; i < 28; i++) { const a = i / 28 * TAU, b = (i + 1) / 28 * TAU, q = (x, t) => [x, R.y + Math.sin(t) * R.r, z + Math.cos(t) * R.r]; K.put([q(-thin, a), q(thin, a), q(thin, b), q(-thin, b)], [0, Math.sin((a + b) / 2), Math.cos((a + b) / 2)], COPPER, 1.1, METAL); }
  K.rod([-0.2, R.y, z], [0.2, R.y, z], 0.028, STEEL, 1.2, METAL, 8);
}

// ── the lever ── `down` 0 up and running, 1 pulled
function lever(K, down) {
  const S = STOP, a = (78 - 100 * down) * RAD, z = S.z, P = (r, dz = 0) => [S.x + Math.cos(a) * r, S.y + Math.sin(a) * r, z + dz];
  K.rod([S.x, S.y, z - 0.12], [S.x, S.y, z + 0.05], 0.07, DARK, 1.2, SATIN, 14); K.rod([S.x, S.y, z + 0.05], [S.x, S.y, z + 0.075], 0.034, BRASS, 1.1, METAL, 8);
  K.rod(P(-0.1), P(S.l * 0.7), 0.024, RED, 1.15, GLOSS, 8); K.rod(P(S.l * 0.68), P(S.l), 0.033, RED, 1.3, GLOSS, 10); K.ball(P(S.l + 0.02), 0.045, RED, 1.35, GLOSS, 10);
}

/** Everything that moves in one room. `S`: { g, run, tape, rotor, down, pens }. */
export function worksBatch(L, placed, S) {
  const b = createBatch(4096);
  for (const p of placed) {
    if (!LIVE_FORMS.has(p.form)) continue;
    const K = kit(L, p, b);
    if (p.form === 'steamengine') engine(K, S.g, S.run); else if (p.form === 'receivers') reels(K, p, S.tape); else if (p.form === 'penboard') pens(K, p, S.pens); else if (p.form === 'cloakset') rotor(K, p, S.rotor, S.run); else lever(K, S.down);
  }
  return b;
}
