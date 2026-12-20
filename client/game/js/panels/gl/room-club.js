// GLASS · A CLUB'S STAGES, DRAWN. The forms in client/shared/club-stage.js, which also says where their
// poles, stools and seats are and what a walker can't pass: so what's drawn here and what's walked are
// one shape. A round stage in glossy acrylic lit from inside, with a chrome lip, a pole and stools round
// its rail; a catwalk of smoked glass with light along its edges and down its middle, bowed as it runs;
// a stage cut like a leaf, its midrib and veins lit; the knot a pair of catwalks start from, with the
// dancers' doorway behind it; and a pod booth, a curved shell round a round table.
//
// Each form is drawn in its piece's own frame (room-fittings.js): x across it, z out of its front, y up.
// The look comes from the row's data (`look.glow`, `bend`, `tip`, `stools`, `gap`), never from a name.

import { MAT } from './ballpark-mesh.js';
import { catwalkAt, leafAt, leafOutline, polesOf, railStools, RAIL_STOOL, podOf, POD, stepTreads } from '../../../../shared/club-stage.js';
import { facing } from '../../../../shared/room-layout.js';

const { GLOSS, METAL, LEATHER, SATIN } = MAT;
// a face that is a light (room-mesh.js GLOW): drawn unlit, at its colour times its strength
const GLOW = 40;
const CHROME = '#e2e6ec';

// a flat face on the piece's top or a wall of it, from points in its frame ([x, y, z]), facing `n`
const face = (c, pts, n, hex, k = 1, mat = GLOSS) => c.K.quad(c.K.solid, pts.map(([x, y, z]) => c.F.P(x, y, z)), c.F.N(...n), c.K.C(hex, k), mat, null, k >= 1.25);
// a strip of light laid flat at height y from (x0, z0) to (x1, z1), `wd` wide
function flatStrip(c, x0, z0, x1, z1, wd, y, hex, k = 1.6) {
  const dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz) || 1, nx = (-dz / l) * wd / 2, nz = (dx / l) * wd / 2;
  face(c, [[x0 - nx, y, z0 - nz], [x0 + nx, y, z0 + nz], [x1 + nx, y, z1 + nz], [x1 - nx, y, z1 - nz]], [0, 1, 0], hex, k, GLOW);
}
// an upright wall along a run of points [[x, z], ...] from y0 to y1, its face turned to the walker's right
// of the way the run goes (`out` -1 turns it the other way)
function wallAlong(c, pts, y0, y1, hex, k = 1, mat = GLOSS, out = 1) {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], ex = bx - ax, ez = bz - az, l = Math.hypot(ex, ez);
    if (l < 1e-4) continue;
    face(c, [[ax, y0, az], [ax, y1, az], [bx, y1, bz], [bx, y0, bz]], [(-ez / l) * out, 0, (ex / l) * out], hex, k, mat);
  }
}
// a pole up from the top of a stage to the ceiling, with a flange each end
function pole(c, x, z, y0, metal = CHROME) {
  const H = c.L?.spec?.h || 3.6, [u, v] = c.F.P(x, 0, z);
  c.K.lathe(u, v, [[0.11, y0], [0.11, y0 + 0.015], [0.06, y0 + 0.035], [0, y0 + 0.035]], metal, 1.15, 18, METAL);
  c.rod(c.F.P(x, y0, z), c.F.P(x, H, z), 0.024, metal === CHROME ? '#dfe2e6' : metal, 1.25, METAL, 12);
  c.K.lathe(u, v, [[0, H - 0.05], [0.07, H - 0.05], [0.07, H], [0, H]], metal, 1, 12, METAL);
}
// a rail stool: a chrome column on a weighted foot, a ring to rest a heel on, a round seat in red vinyl
function railStool(c, x, z) {
  const [u, v] = c.F.P(x, 0, z), s = RAIL_STOOL.seat;
  c.K.lathe(u, v, [[0, 0], [0.2, 0], [0.2, 0.014], [0.15, 0.03], [0.03, 0.05], [0.024, 0.1], [0.024, s - 0.07], [0.05, s - 0.05], [0, s - 0.05]], '#b8bec6', 1.05, 16, METAL);
  c.K.lathe(u, v, [[0.16, 0.3], [0.17, 0.305], [0.17, 0.322], [0.16, 0.328], [0.15, 0.322], [0.15, 0.305], [0.16, 0.3]], '#b8bec6', 1.05, 16, METAL);
  c.K.lathe(u, v, [[0, s - 0.05], [0.19, s - 0.05], [0.215, s - 0.035], [0.222, s - 0.01], [0.2, s + 0.005], [0, s + 0.012]], '#8a1022', c.tired(1), 20, LEATHER);
}

// ── a round stage ──────────────────────────────────────────────────────────────────────────────
// Glossy red acrylic, lit from inside: a domed body, a bright band round its middle, a pale shine on
// its top (the highlight a cherry has, drawn as paint), a chrome lip, and a pool of red on the floor
// round its foot. The pole stands at its middle; the stools round its rail, open where a catwalk comes in.
// `p.body` paints it another colour (the red room's black lacquer) and `p.metal` 'gold' its lip and pole.
const GOLD = '#d8b25a';
function roundstage(c) {
  const { p } = c, R = p.w / 2, h = p.h, glow = p.glow || '#ff2448', body = p.body || '#9a0c22', top = p.body || '#b8102c', metal = p.metal === 'gold' ? GOLD : CHROME;
  c.lat(0, 0, [[0, 0.004], [R - 0.06, 0.004], [R - 0.01, 0.05], [R, 0.16], [R, h - 0.15], [R - 0.02, h - 0.06], [R - 0.06, h - 0.012], [0, h - 0.012]], body, 1.25, 48, GLOSS);
  // the light in the acrylic: a band round the body and a ring at its foot
  c.lat(0, 0, [[R + 0.004, h * 0.46], [R + 0.004, h * 0.54]], glow, 1.7, 48, GLOW);
  c.lat(0, 0, [[R - 0.005, 0.02], [R - 0.005, 0.045]], glow, 1.5, 48, GLOW);
  // the floor round it, washed red
  if (!p.body) c.lat(0, 0, [[R + 0.36, 0.003], [R + 0.02, 0.003]], '#5a0a18', 1.3, 48, GLOW);
  // the top: a deeper disc, a ring of light inside the lip, the shine
  c.lat(0, 0, [[R - 0.07, h - 0.012], [R - 0.12, h], [0, h]], top, 1.3, 48, GLOSS);
  c.lat(0, 0, [[R - 0.16, h + 0.002], [R - 0.2, h + 0.002]], glow, 1.6, 48, GLOW);
  for (let i = 0; i < 9; i++) {
    const a0 = (205 + i * 6) * Math.PI / 180, a1 = a0 + 6 * Math.PI / 180, r0 = R * 0.58, r1 = R * (0.72 + 0.05 * Math.sin((i / 8) * Math.PI));
    const at = (a, r) => [Math.sin(a) * r, h + 0.004, Math.cos(a) * r];
    face(c, [at(a0, r0), at(a0, r1), at(a1, r1), at(a1, r0)], [0, 1, 0], '#ffd6e0', 1.3, GLOSS);
  }
  // the chrome lip at the rail, where a punter puts his drink and his money
  c.lat(0, 0, [[R - 0.005, h - 0.08], [R + 0.035, h - 0.05], [R + 0.04, h - 0.005], [R - 0.05, h + 0.014], [R - 0.1, h + 0.014]], metal, 1.1, 48, METAL);
  for (const q of polesOf(p)) pole(c, q.x, q.z, h + 0.014, metal);
  for (const s of railStools(p)) railStool(c, s.x, s.z);
}

// ── a catwalk ──────────────────────────────────────────────────────────────────────────────────
// Smoked glass on a dark body, a strip of light down each edge of its top, a line of lamps down its
// middle like a runway's, and a lit kick at its foot. It bows `bend` metres to its right as it runs.
function catwalk(c) {
  const { p } = c, hw = p.w / 2, h = p.h, glow = p.glow || '#46ff7a', n = Math.max(6, Math.ceil(p.d / 0.25));
  const L = [], Rt = [], mid = [];
  for (let i = 0; i <= n; i++) {
    const q = catwalkAt(p, i / n), nx = q.tz, nz = -q.tx;
    L.push([q.x - nx * hw, q.z - nz * hw]); Rt.push([q.x + nx * hw, q.z + nz * hw]); mid.push(q);
  }
  for (let i = 0; i < n; i++) {
    const [a0, b0, a1, b1] = [L[i], Rt[i], L[i + 1], Rt[i + 1]];
    face(c, [[a0[0], h, a0[1]], [b0[0], h, b0[1]], [b1[0], h, b1[1]], [a1[0], h, a1[1]]], [0, 1, 0], '#16301e', 1.2, GLOSS);
    face(c, [[a0[0], h - 0.07, a0[1]], [a1[0], h - 0.07, a1[1]], [b1[0], h - 0.07, b1[1]], [b0[0], h - 0.07, b0[1]]], [0, -1, 0], '#0a120c', 1, SATIN);
  }
  // the body under the deck, set back a little so the deck's lip throws a line of shadow
  const inset = (pts, s) => pts.map(([x, z], i) => { const q = mid[i]; return [x - q.tz * s, z + q.tx * s]; });
  wallAlong(c, L.map(([x, z]) => [x, z]), h - 0.07, h, '#122a18', 1.15, GLOSS, 1);
  wallAlong(c, Rt, h - 0.07, h, '#122a18', 1.15, GLOSS, -1);
  wallAlong(c, inset(L, -0.04), 0.09, h - 0.07, '#0c1a10', 1, GLOSS, 1);
  wallAlong(c, inset(Rt, 0.04), 0.09, h - 0.07, '#0c1a10', 1, GLOSS, -1);
  wallAlong(c, inset(L, -0.06), 0, 0.09, glow, 1.45, GLOW, 1);
  wallAlong(c, inset(Rt, 0.06), 0, 0.09, glow, 1.45, GLOW, -1);
  // the end caps
  for (const [i, out] of [[0, -1], [n, 1]]) {
    const a = L[i], b = Rt[i];
    face(c, [[a[0], 0, a[1]], [a[0], h, a[1]], [b[0], h, b[1]], [b[0], 0, b[1]]], [mid[i].tx * out, 0, mid[i].tz * out], '#0c1a10', 1, GLOSS);
  }
  // light along both edges of the top, and the lamps down its middle
  for (let i = 0; i < n; i++) {
    for (const E of [L, Rt]) { const s = E === L ? 1 : -1, q0 = mid[i], q1 = mid[i + 1]; flatStrip(c, E[i][0] + q0.tz * 0.035 * s, E[i][1] - q0.tx * 0.035 * s, E[i + 1][0] + q1.tz * 0.035 * s, E[i + 1][1] - q1.tx * 0.035 * s, 0.022, h + 0.002, glow, 1.7); }
  }
  for (let t = 0.08; t < 0.95; t += 0.42 / p.d) { const q = catwalkAt(p, t); const [u, v] = c.F.P(q.x, 0, q.z); c.K.lathe(u, v, [[0.028, h], [0.028, h + 0.004], [0, h + 0.006]], '#eaffef', 1.8, 10, GLOW); }
}

// ── a leaf ─────────────────────────────────────────────────────────────────────────────────────
// Green glass, its edge brighter, the midrib and the veins off it lit, on a dark green body. Two poles
// stand on its midrib (polesOf), so two dancers share it.
function leafstage(c) {
  const { p } = c, h = p.h, glow = p.glow || '#5cff7e', n = 28, out = leafOutline(p, n);
  const sg = p.tip === 'left' ? -1 : 1, front = out.slice(0, n + 1), back = out.slice(n + 1);
  // the outline so the inside is always on its left, whichever end the point is
  const ring = sg > 0 ? [...front, ...back, front[0]] : [...front, ...back, front[0]].reverse();
  wallAlong(c, ring, 0.08, h - 0.06, '#0e2a14', 1, GLOSS, 1);
  wallAlong(c, ring, h - 0.06, h, '#2a8a3a', 1.2, GLOSS, 1);
  wallAlong(c, ring.map(([x, z]) => [x, z]), 0, 0.08, glow, 1.4, GLOW, 1);
  // the top, strip by strip from the stalk to the point, and the lit edge just inside the lip
  for (let i = 0; i < n; i++) {
    const a = leafAt(p, i / n), b = leafAt(p, (i + 1) / n);
    const pts = [[a.x, h, a.z - a.half], [b.x, h, b.z - b.half], [b.x, h, b.z + b.half], [a.x, h, a.z + a.half]];
    face(c, sg > 0 ? pts : [pts[1], pts[0], pts[3], pts[2]], [0, 1, 0], i % 2 ? '#1f6e2e' : '#23762f', 1.2, GLOSS);
    for (const side of [-1, 1]) flatStrip(c, a.x, a.z + side * Math.max(0, a.half - 0.05), b.x, b.z + side * Math.max(0, b.half - 0.05), 0.02, h + 0.002, glow, 1.6);
  }
  // the midrib, and the veins off it toward the point, alternating sides
  for (let i = 0; i < n; i++) { const a = leafAt(p, i / n), b = leafAt(p, (i + 1) / n); flatStrip(c, a.x, a.z, b.x, b.z, 0.035, h + 0.003, '#c8ffd0', 1.7); }
  for (let j = 0; j < 7; j++) {
    const s0 = 0.12 + j * 0.11, a = leafAt(p, s0), b = leafAt(p, Math.min(0.98, s0 + 0.13)), side = j % 2 ? 1 : -1;
    for (const sd of [side, -side]) flatStrip(c, a.x, a.z, b.x, b.z + sd * b.half * 0.82, 0.016, h + 0.0025, glow, 1.5);
  }
  for (const q of polesOf(p)) pole(c, q.x, q.z, h);
}

// ── the knot ───────────────────────────────────────────────────────────────────────────────────
// Where the catwalks start: a round dais in dark bronze bound with lit amber rings, as a stem's end is
// tied, and behind it the dancers' doorway: an arch of light with a curtain of black strings in it.
function knot(c) {
  const { p } = c, R = p.w / 2, h = p.h, amber = p.glow || '#ffb040', H = Math.min(3.0, (c.L?.spec?.h || 3.6) - 0.4);
  c.lat(0, 0, [[0, 0.004], [R - 0.04, 0.004], [R, 0.06], [R * 0.94, h * 0.5], [R, h - 0.06], [R - 0.04, h], [0, h]], '#4a2e18', 1, 32, SATIN);
  for (const y of [h * 0.28, h * 0.5, h * 0.72]) c.lat(0, 0, [[R * 0.99, y - 0.025], [R * 1.005, y], [R * 0.99, y + 0.025]], amber, 1.55, 32, GLOW);
  c.lat(0, 0, [[R - 0.02, h + 0.002], [R - 0.06, h + 0.002]], amber, 1.6, 32, GLOW);
  // the doorway: two posts and a head at the dais's back edge, light down their inner faces
  const z = -R + 0.04, x = R;
  for (const s of [-1, 1]) {
    c.F.pbox(s * x - 0.07, s * x + 0.07, 0, H, z - 0.06, z + 0.06, '#1a1418', 1, null, METAL);
    c.F.pbox(s * (x - 0.075), s * (x - 0.065), 0.1, H - 0.05, z - 0.03, z + 0.03, amber, 1.7, null, GLOW);
  }
  c.F.pbox(-x - 0.07, x + 0.07, H, H + 0.14, z - 0.06, z + 0.06, '#1a1418', 1, null, METAL);
  c.F.pbox(-x + 0.07, x - 0.07, H - 0.012, H - 0.002, z - 0.03, z + 0.03, amber, 1.7, null, GLOW);
  // the curtain: strings of black beads from the head down to the dais, a few catching the light
  for (let i = 0; i < 24; i++) { const xx = -x + 0.1 + (i + 0.5) * ((2 * x - 0.2) / 24); c.F.pbox(xx - 0.006, xx + 0.006, h + 0.01, H - 0.02, z - 0.006, z + 0.006, i % 5 === 2 ? '#6a4a5a' : '#0c0a0e', 1, null, GLOSS); }
}

// ── a stage's steps ────────────────────────────────────────────────────────────────────────────
// The way up onto a stage (club-stage.js stepTreads): treads in the knot's dark bronze, each a block down
// to the floor, a line of the piece's light along each nosing and a chrome handrail up either side.
function stagesteps(c) {
  const { p } = c, hw = p.w / 2, glow = p.glow || '#ffb040', treads = stepTreads(p);
  for (const [x0, x1, z0, z1, y] of treads) {
    c.F.pbox(x0, x1, 0, y, z0, z1, '#4a2e18', 1, null, SATIN);
    c.F.pbox(x0 + 0.03, x1 - 0.03, y - 0.035, y - 0.012, z1 - 0.008, z1 + 0.004, glow, 1.6, null, GLOW);
  }
  // the rails: a post at the foot and one at the top tread each side, a rod between at hand height
  const zf = p.d / 2 - 0.12, zt = -p.d / 2 + 0.1, yf = treads[0][4], yt = treads[treads.length - 1][4], hand = 0.9;
  for (const s of [-1, 1]) {
    const x = s * (hw - 0.04);
    c.rod(c.F.P(x, yf, zf), c.F.P(x, yf + hand, zf), 0.02, CHROME, 1.2, METAL, 10);
    c.rod(c.F.P(x, yt, zt), c.F.P(x, yt + hand, zt), 0.02, CHROME, 1.2, METAL, 10);
    c.rod(c.F.P(x, yf + hand, zf), c.F.P(x, yt + hand, zt), 0.022, CHROME, 1.25, METAL, 10);
  }
}

// ── a pod booth ────────────────────────────────────────────────────────────────────────────────
// A curved shell in black gloss round a round table, open to the front: oxblood leather inside,
// buttoned, a seat round the table and a line of light along the shell's top and under the seat's lip.
function podbooth(c) {
  const { p } = c, { R, cz, a } = podOf(p), h = p.h, glow = p.glow || '#ff3ab4', n = 18, sy = POD.seat;
  const at = (t, r) => [Math.sin(t) * r, cz - Math.cos(t) * r];
  const arc = (r) => Array.from({ length: n + 1 }, (_, i) => at(-a + (2 * a * i) / n, r));
  const rIn = R - POD.back, rSeat = rIn - POD.seatD;
  // the shell: its outside, its inside in leather above the seat, its top
  wallAlong(c, arc(R), 0, h, '#0e0c10', 1.1, GLOSS, -1);
  wallAlong(c, arc(rIn), sy, h - 0.04, '#5a0e1a', c.tired(1), LEATHER, 1);
  const O = arc(R), I = arc(rIn), S = arc(rSeat);
  for (let i = 0; i < n; i++) {
    face(c, [[I[i][0], h, I[i][1]], [O[i][0], h, O[i][1]], [O[i + 1][0], h, O[i + 1][1]], [I[i + 1][0], h, I[i + 1][1]]], [0, 1, 0], '#141216', 1.1, GLOSS);
    face(c, [[S[i][0], sy, S[i][1]], [I[i][0], sy, I[i][1]], [I[i + 1][0], sy, I[i + 1][1]], [S[i + 1][0], sy, S[i + 1][1]]], [0, 1, 0], '#6a1220', c.tired(1), LEATHER);
    // the buttons on the back, two rows
    const tm = -a + (2 * a * (i + 0.5)) / n, [bx, bz] = at(tm, rIn - 0.006);
    for (const y of [sy + 0.28, sy + 0.52]) if (y < h - 0.1) c.F.pbox(bx - 0.012, bx + 0.012, y - 0.012, y + 0.012, bz - 0.012, bz + 0.012, '#2a060c', 1, null, LEATHER);
  }
  wallAlong(c, arc(rSeat), 0.06, sy, '#2a0810', 1, LEATHER, 1);
  wallAlong(c, arc(rSeat + 0.03), 0.02, 0.05, glow, 1.5, GLOW, 1);
  // the light along the top edge, on the inside
  for (let i = 0; i < n; i++) flatStrip(c, I[i][0], I[i][1], I[i + 1][0], I[i + 1][1], 0.03, h + 0.003, glow, 1.6);
  // the shell's two ends: full height only across the back's own thickness, and the seat's end at seat height,
  // so the end of the bench is open and you step in past it rather than round a wall
  for (const t of [-a, a]) {
    const nrm = [Math.cos(t) * Math.sign(t), 0, Math.sin(t) * Math.sign(t)], [sx, sz] = at(t, rSeat), [ix, iz] = at(t, rIn), [ox, oz] = at(t, R);
    face(c, [[ix, 0, iz], [ix, h, iz], [ox, h, oz], [ox, 0, oz]], nrm, '#141216', 1, GLOSS);
    face(c, [[sx, 0, sz], [sx, sy, sz], [ix, sy, iz], [ix, 0, iz]], nrm, '#2a0810', 1, LEATHER);
  }
  // the table: a pedestal on a disc foot, a black top with a lit edge
  c.lat(0, cz, [[0, 0], [0.26, 0], [0.26, 0.02], [0.06, 0.04], [0.05, POD.tableH - 0.04], [0, POD.tableH - 0.04]], '#1a181c', 1, 18, METAL);
  c.lat(0, cz, [[0, POD.tableH - 0.04], [POD.table, POD.tableH - 0.04], [POD.table, POD.tableH], [0, POD.tableH]], '#101012', 1.1, 32, GLOSS);
  c.lat(0, cz, [[POD.table + 0.003, POD.tableH - 0.032], [POD.table + 0.003, POD.tableH - 0.012]], glow, 1.6, 32, GLOW);
}

export const CLUB_FORMS = Object.freeze({ roundstage, catwalk, leafstage, knot, stagesteps, podbooth });

// ── the rig over a floor of these stages ───────────────────────────────────────────────────────
// (gl/room-mesh.js clubRig hands a room with any of them here.) A halo of light hung over each round
// stage with a spot down its pole, a bar of green light along a leaf, a strobe over the floor between
// them that is the house light when the show stops (gl/club-show.js), a wash that wanders the floor, a
// mirror ball, neon round the walls and an amber lamp over the bar. Six lamps, the renderer's limit:
// the round stages' first, then the leaf's, the strobe, the wash and the bar. And a hazer hung beside each
// round stage's halo, its nozzle turned to the room: where each one is goes on K.fogs ({ p, dir } in the
// room's frame) for gl/room-haze.js, which fills the room with what they put out (gl/club-show.js hazeAt).
// (the neon at 1.0, the room darkened 2026-12-18: at 1.3 the walls' strips lit the room more than its rig did)
export function stagesRig(K, L, { H, D, hu, lamps, lampOn, rod }) {
  const { box, ball, lathe } = K, W = (u, v, y) => L.world(u, v, y), glow = lampOn ? 1.0 : 0.4, steel = '#2a2a2e';
  const fogs = K.fogs || (K.fogs = []);
  const rounds = L.placed.filter((p) => p.form === 'roundstage').slice(0, 2), leaf = L.placed.find((p) => p.form === 'leafstage');
  const bar = L.placed.find((p) => p.form === 'bar');
  const inFrame = (p, x, z) => { const [fu, fv] = facing(p.turn); return [p.u - fv * x + fu * z, p.v + fu * x + fv * z]; };
  for (const p of rounds) {
    const R = p.w / 2, y = H - 0.55, hex = p.glow || '#ff2448';
    // the halo: a dark ring with light all round its underside, on three wires
    lathe(p.u, p.v, [[R * 0.95, y + 0.06], [R * 0.95, y - 0.02], [R * 0.8, y - 0.02], [R * 0.8, y + 0.06], [R * 0.95, y + 0.06]], '#141418', 1, 40, METAL);
    lathe(p.u, p.v, [[R * 0.81, y - 0.025], [R * 0.94, y - 0.025]], hex, lampOn ? 1.8 : 0.5, 40, GLOW);
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + 0.4; rod([p.u + Math.cos(a) * R * 0.88, p.v + Math.sin(a) * R * 0.88, y + 0.06], [p.u + Math.cos(a) * R * 0.88, p.v + Math.sin(a) * R * 0.88, H], 0.005, '#8a8c90', 1); }
    // the spot, on a short pipe off the halo's side, aimed down the pole
    const su = p.u + R * 0.55, sv = p.v;
    rod([su, sv, H], [su, sv, H - 0.3], 0.02, steel, 1);
    lathe(su, sv, [[0.08, H - 0.3], [0.11, H - 0.56], [0, H - 0.56]], '#18181c', 1, 14, METAL);
    lathe(su, sv, [[0.1, H - 0.565], [0, H - 0.565]], '#fff0f4', lampOn ? 2.2 : 0.6, 14, GLOW);
    // (k 1.0: about a metre over her head; at 3.2 it blew her out to white, and 1.4 still washed the stage top out)
    lamps.push({ p: W(p.u, p.v, H - 0.7), annex: false, k: 1.0, tint: [1.2, 0.8, 0.95], fx: { show: 'spot', bpm: 124 } });
    // the hazer, on the halo's other side from the spot: a black box on two drop rods over the ring, a nozzle turned
    // to the room (-v, the front) and a little down, and a red light on its back that says it's on
    const hu0 = p.u - R * 0.55, hv = p.v, hy = H - 0.3;
    for (const du of [-0.12, 0.12]) rod([hu0 + du, hv, H], [hu0 + du, hv, hy + 0.08], 0.008, '#8a8c90', 1);
    box(hu0 - 0.18, hu0 + 0.18, hv - 0.11, hv + 0.11, hy - 0.08, hy + 0.08, '#141416', 1, null, METAL);
    box(hu0 - 0.16, hu0 + 0.16, hv - 0.115, hv - 0.11, hy - 0.06, hy + 0.06, '#0a0a0c', 1, null, METAL);
    box(hu0 - 0.035, hu0 + 0.035, hv - 0.2, hv - 0.11, hy - 0.05, hy + 0.01, '#3a3a40', 1, null, METAL);
    box(hu0 + 0.11, hu0 + 0.14, hv + 0.11, hv + 0.115, hy + 0.03, hy + 0.05, '#ff2030', lampOn ? 1.6 : 0.4, null, GLOW);
    const nz = W(hu0, hv - 0.2, hy - 0.03), ahead = W(hu0, hv - 1.2, hy - 0.45);
    fogs.push({ p: nz, dir: [ahead[0] - nz[0], ahead[1] - nz[1], ahead[2] - nz[2]] });
  }
  if (leaf) {
    // a bar of light along the leaf's midrib, hung on wires, and its lamp at the middle
    const y = H - 0.6, pts = Array.from({ length: 7 }, (_, i) => { const q = leafAt(leaf, i / 6); return inFrame(leaf, q.x, q.z); });
    for (let i = 0; i + 1 < pts.length; i++) {
      rod([pts[i][0], pts[i][1], y], [pts[i + 1][0], pts[i + 1][1], y], 0.035, '#141418', 1);
      rod([pts[i][0], pts[i][1], y - 0.04], [pts[i + 1][0], pts[i + 1][1], y - 0.04], 0.012, leaf.glow || '#5cff7e', lampOn ? 1.8 : 0.5, GLOW);
    }
    for (const q of [pts[1], pts[5]]) rod([q[0], q[1], y], [q[0], q[1], H], 0.005, '#8a8c90', 1);
    const m = pts[3];
    lamps.push({ p: W(m[0], m[1], H - 0.9), annex: false, k: 1.7, tint: [0.6, 1.35, 0.75], fx: { show: 'stage', bpm: 124 } });
  }
  // the strobe between the stages, two flat white faces turned down: the house light when the show stops
  const cu = rounds.length ? rounds.reduce((a, p) => a + p.u, 0) / rounds.length : 0, cv = rounds.length ? rounds.reduce((a, p) => a + p.v, 0) / rounds.length + 1.2 : D / 2;
  for (const du of [-0.4, 0.4]) {
    box(cu + du - 0.26, cu + du + 0.26, cv - 0.07, cv + 0.07, H - 0.2, H - 0.04, '#18181c', 1, null, METAL);
    box(cu + du - 0.23, cu + du + 0.23, cv - 0.05, cv + 0.05, H - 0.21, H - 0.2, '#eef4ff', glow, null, GLOW);
  }
  lamps.push({ p: W(cu, cv, H - 0.4), annex: false, k: 7, tint: [0.95, 1.15, 1.5], fx: { show: 'strobe', bpm: 124 } });
  const NE = L.spec.neon || {}, tintOf = (hx) => [1, 3, 5].map((i) => +(parseInt(hx.slice(i, i + 2), 16) / 255 * 1.5).toFixed(2));
  lamps.push({ p: W(cu, cv, 2.0), annex: false, k: 3.2, tint: NE.wash ? tintOf(NE.wash) : [1.15, 0.15, 1.5], fx: { kind: 'sweep', show: 'wash', bpm: 124, c: W(cu, cv - 1.2, 2.0), r: [3.4, 2.6], speed: 0.45 } });
  // the mirror ball over the floor between the stages
  rod([cu, cv - 1.6, H], [cu, cv - 1.6, H - 0.7], 0.006, '#8a8c90', 1);
  ball(cu, cv - 1.6, H - 0.92, 0.24, '#d8dce4', 1.3, 12, METAL);
  // neon round the walls, high up, magenta, and a line of blue low down, or the room's own (spec.neon)
  const neon = NE.high || '#ff2a8a', low = NE.low || '#3ad8ff';
  for (const [y, hex] of [[H - 0.4, neon], [0.32, low]]) {
    box(-hu + 0.005, -hu + 0.03, 1.6, D - 0.2, y, y + 0.025, hex, glow, null, GLOW);
    box(hu - 0.03, hu - 0.005, 1.6, D - 0.2, y, y + 0.025, hex, glow, null, GLOW);
    box(-hu + 0.2, hu - 0.2, D - 0.03, D - 0.005, y, y + 0.025, hex, glow, null, GLOW);
  }
  if (bar) lamps.push({ p: W(bar.u, bar.v, 2.3), annex: false, k: 0.9, tint: [1, 0.72, 0.55] });
}

// ── fins of light down a club's walls (spec.club 'neo') ───────────────────────────────────────
// In place of the bills: a thin upright strip every so often down the side and back walls, magenta and
// blue in turn (or spec.neon.fins), stopping short of doorways and of anything tall against the wall. `runs` are the walls'
// solid stretches (gl/room-mesh.js solidRuns).
export function drawFins(K, L, runs, { hu, D, H, lampOn }) {
  // (1.1, darkened from 1.5 with the room, 2026-12-18)
  const fins = L.spec.neon?.fins || ['#ff2a8a', '#3ad8ff'], tall = L.placed.filter((p) => p.wall && (p.h || 0) + (p.rise || 0) > 1.3), glow = lampOn ? 1.1 : 0.45;
  let i = 0;
  for (const wall of ['left', 'right', 'back']) for (const [a0, b0] of runs[wall] || []) {
    const lo = Math.max(a0, wall === 'back' ? -hu : 1.7) + 0.4, hi = Math.min(b0, wall === 'back' ? hu : D) - 0.4;
    for (let x = lo; x <= hi; x += 1.5) {
      if (tall.some((p) => p.wall === wall && Math.abs((wall === 'back' ? p.u : p.v) - x) < (p.w || 1) / 2 + 0.12)) continue;
      const hex = fins[i++ % fins.length], y0 = 0.5, y1 = H - 0.75, t = 0.025, o = 0.02;
      if (wall === 'left') { K.box(-hu, -hu + 0.012, x - 0.07, x + 0.07, y0 - 0.04, y1 + 0.04, '#0c0a0e', 1, null, METAL); K.box(-hu + 0.012, -hu + o, x - t, x + t, y0, y1, hex, glow, null, GLOW); }
      else if (wall === 'right') { K.box(hu - 0.012, hu, x - 0.07, x + 0.07, y0 - 0.04, y1 + 0.04, '#0c0a0e', 1, null, METAL); K.box(hu - o, hu - 0.012, x - t, x + t, y0, y1, hex, glow, null, GLOW); }
      else { K.box(x - 0.07, x + 0.07, D - 0.012, D, y0 - 0.04, y1 + 0.04, '#0c0a0e', 1, null, METAL); K.box(x - t, x + t, D - o, D - 0.012, y0, y1, hex, glow, null, GLOW); }
    }
  }
}

// ── the Cherry Pit's bar (`look.dress: 'cherry'`) ────────────────────────────────────────────────
// Built for the room it's in: a front of oxblood leather buttoned in diamonds between bronze pilasters, on a
// black plinth lit red at the foot; a top of black terrazzo with its red chips, edged in bronze and lit red under
// the lip; a bronze rail for a foot; and at each end a lamp shaped like the sign, two red glass cherries on a
// bronze stem, lit from inside. Its front faces whoever's drinking (+z), as every bar's does.
const BRONZE = '#b8904a';
export function cherryBar(c) {
  const { F, p } = c, { pbox, P } = F, hw = p.w / 2, hd = p.d / 2, h = p.h, lit = c.K?.lampOn === false ? 0.35 : 1;
  // the plinth, set back, and the red line along its foot
  pbox(-hw + 0.06, hw - 0.06, 0, 0.12, -hd + 0.06, hd - 0.12, '#0c0a0c', 0.9, null, GLOSS);
  pbox(-hw + 0.08, hw - 0.08, 0.01, 0.03, hd - 0.12, hd - 0.1, '#ff1a34', 1.7 * lit, null, GLOW);
  // the body, and the leather on its front
  pbox(-hw + 0.04, hw - 0.04, 0.12, h - 0.06, -hd + 0.04, hd - 0.1, '#1a0a0e', 1, null, GLOSS);
  const bays = Math.max(2, Math.round((p.w - 0.1) / 0.85)), bw = (p.w - 0.1) / bays;
  for (let i = 0; i < bays; i++) {
    const x0 = -hw + 0.05 + i * bw;
    pbox(x0 + 0.045, x0 + bw - 0.045, 0.16, h - 0.12, hd - 0.1, hd - 0.05, '#8a1424', 1, { t: 'roomTufted', c: '#8a1424' }, LEATHER);
  }
  // bronze pilasters between the bays and at both ends, a bronze band along the top of the leather
  for (let i = 0; i <= bays; i++) { const x = -hw + 0.05 + i * bw; pbox(x - 0.03, x + 0.03, 0.12, h - 0.06, hd - 0.1, hd - 0.035, BRONZE, 1.1, null, METAL); }
  pbox(-hw + 0.04, hw - 0.04, h - 0.12, h - 0.09, hd - 0.1, hd - 0.04, BRONZE, 1.1, null, METAL);
  // the top: black terrazzo over a bronze edge, the red under its lip
  pbox(-hw, hw, h - 0.06, h - 0.045, -hd, hd + 0.04, BRONZE, 1.05, null, METAL);
  pbox(-hw, hw, h - 0.045, h, -hd, hd + 0.04, '#ffffff', 1, { t: 'roomNoir', c: '#ffffff' }, GLOSS);
  pbox(-hw + 0.06, hw - 0.06, h - 0.075, h - 0.062, hd - 0.03, hd + 0.02, '#ff2238', 1.8 * lit, null, GLOW);
  // the foot rail on bronze brackets
  c.rod(P(-hw + 0.1, 0.22, hd + 0.06), P(hw - 0.1, 0.22, hd + 0.06), 0.022, BRONZE, 1.1, METAL, 10);
  for (const x of [-hw + 0.25, 0, hw - 0.25]) c.rod(P(x, 0.22, hd + 0.06), P(x, 0.22, hd - 0.06), 0.012, BRONZE, 1.1, METAL, 8);
  // a cherry lamp at each end of the top
  for (const sx of [-1, 1]) {
    const x = sx * (hw - 0.2), z = -0.05, y = h;
    c.lat(x, z, [[0, y], [0.07, y], [0.07, y + 0.015], [0.02, y + 0.03], [0, y + 0.03]], BRONZE, 1.1, 14, METAL);
    const top = [x, y + 0.5, z];
    for (const [dx, dz] of [[-0.09, 0.03], [0.08, -0.02]]) {
      const gx = x + dx, gz = z + dz, gy = y + 0.13;
      c.rod(P(gx, gy + 0.06, gz), P(...top), 0.006, '#7a8a3a', 1, METAL, 6);
      c.lat(gx, gz, Array.from({ length: 9 }, (_, i) => { const a = -Math.PI / 2 + (i / 8) * Math.PI; return [Math.cos(a) * 0.075, gy + Math.sin(a) * 0.07]; }), '#ff1a36', 1.9 * lit, 16, GLOW);
    }
    c.rod(P(x, y + 0.03, z), P(...top), 0.008, BRONZE, 1.05, METAL, 6);
    c.lat(top[0], top[2], [[0, top[1] - 0.01], [0.05, top[1]], [0.02, top[1] + 0.02], [0, top[1] + 0.02]], '#4a8a2a', 1, 8, GLOSS);
  }
}
