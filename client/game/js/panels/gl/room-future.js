// GLASS 2 · A ROOM FROM THE FUTURE. What a new-built, expensive room has past its walls: lines of light let into the
// floor and ceiling edges, hologram tables, lit glass floor panels, walls of smoked panels with light in the joints, and
// a reactor core standing floor to ceiling. Pure: batches, no GL. Drawn by the Room Stage and by GLASS's one-world
// interiors alike, since both take the room's mesh from room-mesh.js.
//
// ⚠ IT'S ALL DATA. A room asks for this with keys in `flags.room.decor`; nothing here knows whose room it is:
//   edgelight { hex?, floor?: true, ceiling?: true, k? }      a line of light round the floor's edge and the ceiling's.
//                                                              In a hull room (spec.hull) it follows the sides' taper
//   holos     [{ at: [u, v], show: 'globe'|'ship'|'chart'|'bars', y?, r?, hex?, turn?, plinth?: false, from? }]
//             a hologram over a round steel projector plinth (y is the hologram's middle, r its radius)
//   lightfloor [{ at: [u, v], w, d, kind?: 'sea'|'grid', hex? }]   a lit glass panel let into the floor, walked on
//   fins      { on: [walls], gap?, hex?, glow?, y0?, y1? }   smoked panels on a wall's solid runs, a lit reveal between each
//   cores     [{ at: [u, v], r?, hex? }]                      a reactor column, floor to ceiling, lit through its glass, or (`kind: 'finned'`) a black one in cooling fins
//
// Every lit face but a finned core's dims to an ember with the room's lights off (ctx.lampOn), so a dark room stays dark.
// room-layout.js decorSolids keeps the walk out of a plinth and a core.

import { MAT } from './ballpark-mesh.js';
import { hullHalf } from '../../../../shared/room-layout.js';

const { GLOSS, METAL, MATTE } = MAT;
const GLOW = 40;
const TAU = Math.PI * 2;
const hex6 = (s, d) => (/^#[0-9a-f]{6}$/i.test(s || '') ? s : d);
const num = (x, d, lo = -Infinity, hi = Infinity) => (Number.isFinite(Number(x)) ? Math.max(lo, Math.min(hi, Number(x))) : d);
const isAt = (c) => Array.isArray(c?.at) && c.at.length >= 2 && Number.isFinite(c.at[0]) && Number.isFinite(c.at[1]);
const STEEL = '#8d949c', STEEL_DARK = '#2a2e33';

export const FUTURE_PLINTH = 0.08;   // a projector plinth's reach past its hologram's radius, for decorSolids

// A lit ribbon along a polyline of [u, v, y] points, `w` wide, drawn as two crossed strips so it reads from any side.
function ribbon(K, pts, w, col) {
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const du = b[0] - a[0], dv = b[1] - a[1], l = Math.hypot(du, dv) || 1;
    const su = (-dv / l) * w / 2, sv = (du / l) * w / 2;
    K.quad(K.solid, [[a[0] - su, a[1] - sv, a[2]], [b[0] - su, b[1] - sv, b[2]], [b[0] + su, b[1] + sv, b[2]], [a[0] + su, a[1] + sv, a[2]]], [0, 1, 0], col, GLOW, null, true);
    K.quad(K.solid, [[a[0], a[1], a[2] - w / 2], [b[0], b[1], b[2] - w / 2], [b[0], b[1], b[2] + w / 2], [a[0], a[1], a[2] + w / 2]], K.nrmOf(-dv / l, 0, du / l), col, GLOW, null, true);
  }
}
const circle = (u, v, y, r, n = 28, f = (a) => [u + Math.cos(a) * r, v + Math.sin(a) * r, y]) => Array.from({ length: n + 1 }, (_, i) => f((i / n) * TAU));

// ── the line of light round the edges ───────────────────────────────────────────────────────────────
function edgelight(K, L, c, { H, lampOn }) {
  const hex = hex6(c.hex, '#7fd8ff'), k = num(c.k, 1.8, 1.25, 3);
  const col = K.C(lampOn ? hex : '#20303a', lampOn ? k : 1.3);
  const hull = L.spec.hull, D = L.d, hu = L.w / 2, IN = 0.035;
  const half = (v, t) => (hull ? hullHalf(hull, v, t) : hu) - IN;
  const loop = (y, t) => {
    const n = hull ? Math.max(2, Math.ceil(D / 0.5)) : 1, side = [];
    for (let i = 0; i <= n; i++) { const v = IN + (D - 2 * IN) * (i / n); side.push([v, half(v, t)]); }
    const right = side.map(([v, h]) => [h, v, y]), left = side.map(([v, h]) => [-h, v, y]).reverse();
    ribbon(K, [...right, ...left, right[0]], 0.025, col);
  };
  if (c.floor !== false) loop(0.03, 0);
  if (c.ceiling !== false) loop(H - 0.03, 1);
  // what it throws, for a room whose light is baked (spec.mood): a faint wash off the edge, a lamp every metre and a half
  const tint = tintOf(hex), n = Math.max(1, Math.round(D / 1.5)), y = c.ceiling !== false ? H - 0.12 : 0.14;
  for (let i = 0; i < n; i++) { const v = D * (i + 0.5) / n, h = half(v, c.ceiling !== false ? 1 : 0) - 0.12; for (const s of [-1, 1]) K.fit?.(s * h, v, y, { k: 0.05 * k, r: 0.8, shape: 'globe', near: 0.2, tint }); }
}
// a colour as a light's tint: its channels over their mean, so a line of any colour throws the same amount
const tintOf = (hex) => { const q = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), m = (q[0] + q[1] + q[2]) / 3 || 1; return q.map((v) => v / m); };

// ── holograms ───────────────────────────────────────────────────────────────────────────────────────
function holo(K, c, { lampOn }) {
  const [u, v] = c.at, r = num(c.r, 0.45, 0.15, 2), y = num(c.y, 1.1, 0.5, 2.4), turn = num(c.turn, 0) * Math.PI / 180;
  const hex = hex6(c.hex, '#58e0ff'), col = K.C(lampOn ? hex : '#183038', lampOn ? 2.2 : 1.3), dim = K.C(lampOn ? hex : '#183038', lampOn ? 1.6 : 1.26);
  // the projector: a steel drum with a lit lens and a lit ring round its top
  // (`plinth: false` hangs it over something else that throws it, a chart table's glass say, whose top is `from` high)
  const bare = c.plinth === false, pr = bare ? 0 : r + FUTURE_PLINTH, top = bare ? num(c.from, 0.95, 0.3, 2) : 0.72;
  if (!bare) {
  // a slim waisted pedestal: a wide foot, a narrow stem, a flared head under the lens
  K.lathe(u, v, [[pr * 0.7, 0], [pr * 0.7, 0.03], [pr * 0.3, 0.09], [pr * 0.22, top - 0.2], [pr * 0.6, top - 0.06], [pr, top - 0.03], [pr, top], [0, top]], STEEL_DARK, 1, 32, GLOSS);
  K.lathe(u, v, [[pr * 0.235, 0.12], [pr * 0.235, top - 0.22]], hex, lampOn ? 1.5 : 1.26, 24, GLOW);
  K.lathe(u, v, [[pr * 0.98, top + 0.002], [pr * 0.9, top + 0.002], [pr * 0.9, top + 0.004]], hex, lampOn ? 1.8 : 1.3, 32, GLOW);
  K.lathe(u, v, [[r * 0.35, top + 0.003], [0, top + 0.003]], hex, lampOn ? 2.2 : 1.3, 20, GLOW);
  }
  // the beam's edge: four faint lines up from the lens to the figure
  const yb = y - r * 0.9;
  if (yb > top + 0.05) for (let i = 0; i < 4; i++) { const a = turn + (i / 4) * TAU + Math.PI / 4; ribbon(K, [[u + Math.cos(a) * r * 0.3, v + Math.sin(a) * r * 0.3, top + 0.01], [u + Math.cos(a) * r * 0.85, v + Math.sin(a) * r * 0.85, yb]], 0.01, dim); }
  const rot = (x, z) => [u + x * Math.cos(turn) - z * Math.sin(turn), v + x * Math.sin(turn) + z * Math.cos(turn)];
  const show = c.show || 'globe';
  K.fit?.(u, v, y, { k: 0.3, r: 0.8, shape: 'globe', near: Math.max(0.42, pr + 0.1), tint: tintOf(hex) });
  if (show === 'globe') {
    for (const t of [-0.6, -0.3, 0, 0.3, 0.6]) ribbon(K, circle(u, v, y + t * r, r * Math.cos(Math.asin(t))), 0.013, t ? dim : col);
    for (let m = 0; m < 4; m++) { const a = turn + (m / 4) * Math.PI; ribbon(K, circle(0, 0, 0, r, 28, (b) => [u + Math.cos(a) * Math.cos(b) * r, v + Math.sin(a) * Math.cos(b) * r, y + Math.sin(b) * r]), 0.013, dim); }
    // a few lit points on it: ports, ships
    for (let i = 0; i < 6; i++) { const a = turn + i * 2.1, b = -0.4 + ((i * 37) % 9) / 10; const p = [u + Math.cos(a) * Math.cos(b) * r, v + Math.sin(a) * Math.cos(b) * r, y + Math.sin(b) * r]; K.box(p[0] - 0.012, p[0] + 0.012, p[1] - 0.012, p[1] + 0.012, p[2] - 0.012, p[2] + 0.012, '#ffd36a', 2, null, GLOW); }
  } else if (show === 'ship') {
    // a yacht's plan at three levels, bow along +z of the turn, stepping in as it rises
    const plan = (s) => [[0, 1], [0.32, 0.55], [0.4, 0], [0.38, -0.8], [0.3, -1], [-0.3, -1], [-0.38, -0.8], [-0.4, 0], [-0.32, 0.55], [0, 1]].map(([x, z]) => [x * s, z * s]);
    const lv = [[y - r * 0.45, 1, col], [y - r * 0.1, 0.92, dim], [y + r * 0.2, 0.7, col], [y + r * 0.45, 0.45, dim]];
    for (const [yy, s, cc] of lv) ribbon(K, plan(s * r).map(([x, z]) => [...rot(x, z), yy]), 0.013, cc);
    for (const [x, z] of plan(r).slice(0, -1)) { const [pu, pv] = rot(x, z); ribbon(K, [[pu, pv, y - r * 0.45], [pu * 0.92 + u * 0.08, pv * 0.92 + v * 0.08, y - r * 0.1]], 0.005, dim); }
    ribbon(K, circle(0, 0, 0, r * 0.2, 16, (a) => { const [pu, pv] = rot(Math.cos(a) * r * 0.2, -0.62 * r + Math.sin(a) * r * 0.2); return [pu, pv, y - r * 0.44]; }), 0.01, col);
  } else if (show === 'chart') {
    const yy = y - r * 0.3;
    ribbon(K, circle(u, v, yy, r), 0.01, col);
    for (let i = -3; i <= 3; i++) { const x = (i / 4) * r, h = Math.sqrt(Math.max(0, r * r - x * x)); ribbon(K, [[...rot(x, -h), yy], [...rot(x, h), yy]], 0.007, dim); ribbon(K, [[...rot(-h, x), yy], [...rot(h, x), yy]], 0.007, dim); }
    // a coast and a course plotted across it
    const coast = Array.from({ length: 12 }, (_, i) => { const t = i / 11; return [...rot((-0.9 + t * 1.5) * r, (0.55 - 0.3 * Math.sin(t * 5)) * r * 0.9), yy + 0.004]; });
    ribbon(K, coast, 0.008, K.C(lampOn ? '#9dff9a' : '#1c3020', lampOn ? 1.8 : 1.3));
    ribbon(K, [[...rot(-0.5 * r, -0.6 * r), yy + 0.01], [...rot(0, -0.1 * r), yy + 0.06], [...rot(0.45 * r, 0.25 * r), yy + 0.01]], 0.01, K.C(lampOn ? '#ffb04a' : '#302010', lampOn ? 2 : 1.3));
  } else {
    // bars: a ring of readings
    for (let i = 0; i < 14; i++) { const a = turn + (i / 14) * TAU, h = r * (0.3 + 0.7 * (((i * 53) % 17) / 16)); const p = [u + Math.cos(a) * r * 0.8, v + Math.sin(a) * r * 0.8]; ribbon(K, [[p[0], p[1], y - r * 0.6], [p[0], p[1], y - r * 0.6 + h]], 0.03, i % 3 ? dim : col); }
    ribbon(K, circle(u, v, y - r * 0.6, r * 0.9), 0.01, col);
  }
}

// ── a lit glass panel in the floor ──────────────────────────────────────────────────────────────────
function lightfloor(K, c, { lampOn }) {
  const [u, v] = c.at, w = num(c.w, 1.2, 0.3, 8), d = num(c.d, 1.2, 0.3, 8), kind = c.kind || 'sea';
  const hex = hex6(c.hex, kind === 'sea' ? '#1a6f9a' : '#16384a');
  const u0 = u - w / 2, u1 = u + w / 2, v0 = v - d / 2, v1 = v + d / 2, F = 0.05;
  for (const [a0, a1, b0, b1] of [[u0 - F, u1 + F, v0 - F, v0], [u0 - F, u1 + F, v1, v1 + F], [u0 - F, u0, v0, v1], [u1, u1 + F, v0, v1]]) K.box(a0, a1, b0, b1, 0, 0.008, STEEL, 1, null, METAL);
  K.box(u0, u1, v0, v1, 0, 0.004, lampOn ? hex : '#0a1a22', lampOn ? 1.5 : 1.25, null, GLOW);
  const line = K.C(lampOn ? (kind === 'sea' ? '#8fe6ff' : '#46b8e0') : '#10242c', lampOn ? 1.7 : 1.28);
  K.fit?.(u, v, 0.12, { k: 0.4, r: 1, shape: 'up', near: 0.3, tint: tintOf(kind === 'sea' ? '#4fc0e8' : hex6(c.hex, '#46b8e0')) });
  if (kind === 'sea') {
    // caustics: wavering lines of brighter water
    for (let i = 0; i < 7; i++) {
      const vv = v0 + d * ((i + 0.5) / 7), pts = [];
      for (let j = 0; j <= 12; j++) { const t = j / 12; pts.push([u0 + 0.03 + (w - 0.06) * t, Math.min(v1 - 0.03, Math.max(v0 + 0.03, vv + Math.sin(t * 9 + i * 1.7) * d * 0.035)), 0.0055]); }
      ribbon(K, pts, 0.012, line);
    }
    // a few fish, darker shapes under the glass
    for (let i = 0; i < 3; i++) { const fu = u0 + w * (0.25 + 0.25 * i), fv = v0 + d * (0.3 + 0.2 * ((i * 7) % 3)); K.box(fu - 0.09, fu + 0.09, fv - 0.025, fv + 0.025, 0.0045, 0.005, '#0b2c3c', 1); K.box(fu + 0.09, fu + 0.13, fv - 0.04, fv + 0.04, 0.0045, 0.005, '#0b2c3c', 1); }
  } else {
    const n = Math.max(2, Math.round(w / 0.3)), m = Math.max(2, Math.round(d / 0.3));
    for (let i = 1; i < n; i++) { const x = u0 + (w * i) / n; ribbon(K, [[x, v0, 0.0055], [x, v1, 0.0055]], 0.008, line); }
    for (let j = 1; j < m; j++) { const z = v0 + (d * j) / m; ribbon(K, [[u0, z, 0.0055], [u1, z, 0.0055]], 0.008, line); }
  }
}

// ── smoked panels with lit joints ───────────────────────────────────────────────────────────────────
function fins(K, L, runs, c, { H, lampOn }) {
  const gap = num(c.gap, 0.9, 0.4, 3), hex = hex6(c.hex, '#16191d'), glow = hex6(c.glow, '#8fd3ff');
  const y0 = num(c.y0, 0.12, 0, H - 0.5), y1 = num(c.y1, H - 0.12, y0 + 0.3, H);
  const hu = L.w / 2, D = L.d, hull = !!L.spec.hull;
  const on = Array.isArray(c.on) ? c.on : ['back'];
  const at = (wall, a0, a1, d0, d1, yA, yB, col, k, surf) => {
    if (wall === 'front') K.box(a0, a1, d0, d1, yA, yB, col, k, null, surf);
    else if (wall === 'back') K.box(a0, a1, D - d1, D - d0, yA, yB, col, k, null, surf);
    else if (wall === 'left') K.box(-hu + d0, -hu + d1, a0, a1, yA, yB, col, k, null, surf);
    else K.box(hu - d1, hu - d0, a0, a1, yA, yB, col, k, null, surf);
  };
  for (const [wall, rs] of Object.entries(runs || {})) {
    if (!on.includes(wall) || (hull && (wall === 'left' || wall === 'right'))) continue;
    for (let [a, b] of rs) {
      if (wall === 'left' || wall === 'right') { a = Math.max(a, 0); b = Math.min(b, D); }
      if (b - a < 0.3) continue;
      const n = Math.max(1, Math.round((b - a) / gap)), step = (b - a) / n;
      for (let i = 0; i < n; i++) at(wall, a + i * step + 0.012, a + (i + 1) * step - 0.012, 0.03, 0.05, y0, y1, hex, 1, GLOSS);
      for (let i = 0; i <= n; i++) { const x = a + i * step; at(wall, x - 0.008, x + 0.008, 0.025, 0.035, y0, y1, lampOn ? glow : '#1a2a30', lampOn ? 1.7 : 1.28, GLOW); }
      at(wall, a, b, 0.025, 0.045, y0 - 0.02, y0, STEEL, 1, METAL);
      at(wall, a, b, 0.025, 0.045, y1, y1 + 0.02, STEEL, 1, METAL);
    }
  }
}

// ── a reactor core ──────────────────────────────────────────────────────────────────────────────────
function core(K, c, { H, lampOn }) {
  const [u, v] = c.at, r = num(c.r, 0.5, 0.2, 1.5), hex = hex6(c.hex, '#6fd8ff');
  // `cut`: one column through two decks (a room with a `well`), drawn by each as its own half: 'top' goes on up through the
  // ceiling, 'foot' comes up through the floor. `taps`: [[u, v, y]], what it feeds, each by a lagged pipe overhead
  const base = c.cut === 'foot' ? 0 : 0.55, top = c.cut === 'top' ? H : H - 0.45;
  for (const q of c.taps || []) if (Array.isArray(q) && q.length === 3 && q.every(Number.isFinite)) tap(K, u, v, r, q, Math.min(H - 0.32, 2.62));
  // it lights the space it stands in, from three heights, past its own steel
  for (const t of [0.2, 0.5, 0.8]) K.fit?.(u, v, base + (top - base) * t, { k: c.kind === 'finned' ? 0.3 : 0.75, r: 1.5, shape: 'globe', near: r + 0.35, tint: tintOf(hex) });
  if (c.cut !== 'foot') K.lathe(u, v, [[r + 0.22, 0], [r + 0.22, 0.12], [r + 0.12, 0.2], [r + 0.12, base], [0, base]], STEEL_DARK, 1, 32, METAL);
  if (c.cut !== 'top') K.lathe(u, v, [[0, top], [r + 0.12, top], [r + 0.12, H - 0.15], [r + 0.22, H - 0.08], [r + 0.22, H]], STEEL_DARK, 1, 32, METAL);
  // `kind: 'finned'`: no glass at all, a black casing in cooling fins, with a line of light in every fourth gap. It's a power
  // plant, so it's still lit with the room's lamps off: they're what has failed, and it hasn't
  if (c.kind === 'finned') {
    const y0 = c.cut === 'foot' ? 0 : base, y1 = c.cut === 'top' ? H : top, n = Math.max(1, Math.round((y1 - y0) / 0.13)), g = (y1 - y0) / n;
    K.lathe(u, v, [[r - 0.02, y0], [r - 0.02, y1]], '#0c0e10', 1.15, 40, METAL);
    for (let i = 0; i < n; i++) {
      const y = y0 + (i + 0.5) * g;
      K.lathe(u, v, [[r - 0.02, y - 0.02], [r + 0.1, y - 0.011], [r + 0.1, y + 0.011], [r - 0.02, y + 0.02]], '#1b1f23', 1.2, 40, METAL);
      if (i % 4 === 3 && i < n - 1) K.lathe(u, v, [[r - 0.012, y + g / 2 - 0.018], [r - 0.012, y + g / 2 + 0.018]], hex, lampOn ? 1.5 : 2.2, 40, lampOn ? GLOW : MAT.EMISSIVE);
    }
    return;
  }
  // the glass, lit from inside, banded by steel rings
  const seg = 5, len = (top - base) / seg;
  for (let i = 0; i < seg; i++) {
    const y0 = base + i * len, y1 = y0 + len;
    K.lathe(u, v, [[r, y0 + 0.03], [r, y1 - 0.03]], lampOn ? hex : '#16303a', lampOn ? 1.6 + 0.15 * (i % 2) : 1.3, 32, GLOW);
    K.lathe(u, v, [[r + 0.05, y1 - 0.03], [r + 0.05, y1 + 0.03]], STEEL, 1, 32, METAL);
  }
  // the hot heart: a brighter column inside, seen through the glass's top and bottom
  if (c.cut !== 'top') K.lathe(u, v, [[0, top - 0.01], [r * 0.4, top - 0.01]], lampOn ? '#e8fbff' : '#203038', lampOn ? 2.4 : 1.3, 20, GLOW);
  // four struts to the deckhead
  for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + Math.PI / 4, x = u + Math.cos(a) * (r + 0.17), z = v + Math.sin(a) * (r + 0.17); K.box(x - 0.03, x + 0.03, z - 0.03, z + 0.03, base, top, STEEL, 1, null, METAL); }
}

// a pipe off the column at height y0, square across to what it feeds and down to y, lagged, with a flange at each end
function tap(K, u, v, r, [tu, tv, ty], y0) {
  const R = 0.085, LAG = '#c9ced2', du = tu - u, dv = tv - v, first = Math.abs(du) > Math.abs(dv);
  const mid = first ? [tu, v] : [u, tv], legs = [[[u, v], mid], [mid, [tu, tv]]];
  const run = (a, b, y) => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 0.05) return;
    const d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n = 12, at = (s, g) => [a[0] + d[0] * s - d[1] * Math.cos(g) * R, a[1] + d[1] * s + d[0] * Math.cos(g) * R, y + Math.sin(g) * R];
    const s0 = a[0] === u && a[1] === v ? r * 0.98 : -R * 0.7;
    for (let i = 0; i < n; i++) { const g0 = i / n * TAU, g1 = (i + 1) / n * TAU, m = (g0 + g1) / 2; K.quad(K.solid, [at(s0, g0), at(s0, g1), at(l + R * 0.7, g1), at(l + R * 0.7, g0)], K.nrmOf(-d[1] * Math.cos(m), Math.sin(m), d[0] * Math.cos(m)), K.C(LAG), METAL); }
    for (let s = s0 + 0.35; s < l - 0.1; s += 0.7) for (let i = 0; i < n; i++) { const g0 = i / n * TAU, g1 = (i + 1) / n * TAU, m = (g0 + g1) / 2, q = (t, g) => { const p = at(t, g); return [p[0] - d[1] * Math.cos(g) * 0.012, p[1] + d[0] * Math.cos(g) * 0.012, p[2] + Math.sin(g) * 0.012]; }; K.quad(K.solid, [q(s, g0), q(s, g1), q(s + 0.04, g1), q(s + 0.04, g0)], K.nrmOf(-d[1] * Math.cos(m), Math.sin(m), d[0] * Math.cos(m)), K.C(STEEL_DARK), METAL); }
  };
  for (const [a, b] of legs) run(a, b, y0);
  K.lathe(tu, tv, [[R, ty], [R, y0 + R]], LAG, 1, 12, METAL);
  K.lathe(tu, tv, [[0, y0 + R + 0.005], [R * 1.02, y0 + R], [R * 1.02, y0 - R]], LAG, 1, 12, METAL);
  K.lathe(tu, tv, [[R + 0.05, ty], [R + 0.05, ty + 0.035], [R, ty + 0.035]], STEEL_DARK, 1, 12, METAL);
}

export function drawFutureDecor(K, L, dc, ctx) {
  const H = ctx?.H || L.spec?.h || 2.7, c2 = { ...ctx, H, lampOn: ctx?.lampOn !== false };
  if (dc.edgelight && typeof dc.edgelight === 'object') edgelight(K, L, dc.edgelight, c2);
  for (const c of [].concat(dc.holos || [])) if (isAt(c)) holo(K, c, c2);
  for (const c of [].concat(dc.lightfloor || [])) if (isAt(c)) lightfloor(K, c, c2);
  if (dc.fins && typeof dc.fins === 'object') fins(K, L, ctx?.runs, dc.fins, c2);
  for (const c of [].concat(dc.cores || [])) if (isAt(c)) core(K, c, c2);
}
