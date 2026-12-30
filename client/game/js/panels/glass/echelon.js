// THE ECHELON, FROM OUTSIDE (docs/proposals/echelon-superyacht.md): her hull, her deckhouse and everything on her decks.
//
// All of it comes off client/shared/yacht-hull.js, the table her rooms are fitted to: a window is cut in her side where the
// room behind it has one, and no face here ever passes through a room. Edit the table, never a number that's in both.
//
// SHE'S BUILT ONCE, IN HER OWN FRAME, AND MOVED BY ONE MATRIX. The records stay on the GPU (windshield.js bayGroup) and
// `drawEchelon` hands over where she is: heading, heave, roll and pitch. The gl/solids.js ship materials light her there.
//
// ⚠ HER GLASS AND HER OPEN DECKS ARE KEPT ROOM BY ROOM (`rooms`), and a room ROOM is drawing leaves its own out
// (`rooms` in drawEchelon, off the frame's own list). So your windows have nothing of hers in front of them, and
// everything else of her is still there past them: her rail, her side deck, her bow. Nothing is cut in a shader.
//
// ⚠ NO CLOCK IN THE BUILD. What moves (the radar) or comes and goes (the ladder, the gate, the lights) is a group of its
// own or is drawn each frame.
//
// Pure but for `K`, the renderer's helpers: no imports from windshield.js, so scripts/shapes/yacht.mjs can build her alone.
import { TILE_M } from '../../../../shared/world-scale.js';
import {
  YACHT_ROOMS, HOUSE, PLATES, DECK_H, deckM, hullHalfM, sheerM, stemAt, roomSides, windowsOf, TRANSOM_FZ, STEM_FZ, KEEL_M, RAKE_M,
  GLASS_WALL, YACHT_SCOPE, YACHT_GANGWAY_FZ, YACHT_GANGWAY_W, M_OY, YACHT_PAD_OY, yachtGangway, QUAY_Z,
} from '../../../../shared/yacht-hull.js';
import { LEGEND_STROKES } from '../../../../shared/legend-font.js';

const k1 = 1 / TILE_M, MAIN = deckM(0), LIFT = 0.012;
// The materials (gl/solids.js: the ship's own are -8 to -11)
export const SHIP_TEX = Object.freeze({ lacquer: -8, glass: -9, teak: -10, lit: -11, metal: -3, matte: -2 });
const M = SHIP_TEX;
const BLACK = [10, 12, 17], PANEL = [15, 18, 25], FOUL = [66, 15, 17], SILVER = [176, 184, 194], CHROME = [206, 213, 222], WHITE = [214, 214, 208],
  SOFFIT = [188, 184, 174], TEAK = [170, 146, 116], PEARL = [150, 154, 160], DARK = [26, 28, 33], WARM = [255, 206, 150], CUSHION = [218, 212, 200], RUBBER = [30, 32, 36];
// How warm a room's lamps are through its glass after dark, where they aren't the ordinary
const LAMP = { bridge: [150, 190, 235], galley: [236, 236, 226], control: [206, 226, 240], beach: [170, 220, 235], sky: [255, 190, 150], saloon: [255, 214, 160], suite: [255, 196, 140] };

const rest = ([sx, fz, z]) => [sx * k1, -fz * k1, z * k1];
const nrm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const lerp = (a, b, t) => a + (b - a) * t;
const mix3 = (p, q, t) => [lerp(p[0], q[0], t), lerp(p[1], q[1], t), lerp(p[2], q[2], t)];

/** Everything of her, as lists of records: `body` and the finer `trim` and `fine`, `rooms` by room, the two `gate`s in
 *  her bulwark, and the `radar` about its own spindle at `radarAt`. */
export function buildEchelon() {
  const G = { body: [], trim: [], fine: [], rooms: {}, gate: { port: [], starboard: [] }, radar: [], radarAt: [0, 0, 0] };
  let out = G.body;
  const into = (list, fn) => { const was = out; out = list; fn(); out = was; };
  const roomOf = (key) => G.rooms[key] || (G.rooms[key] = []);
  // one face, its corners [sx, fz, z] in metres. `vn` its corners' own normals in the same frame; `span` the room's
  // [aft, fore] behind a pane, which the glass material looks into
  const face = (ps, tex, rgb, o = null) => {
    const p = ps.map(rest);
    const [a, b, c] = p, e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    if (Math.hypot(...n) < 1e-14 && p.length > 3) { const d = p[3], g = [d[0] - a[0], d[1] - a[1], d[2] - a[2]]; n = [f[1] * g[2] - f[2] * g[1], f[2] * g[0] - f[0] * g[2], f[0] * g[1] - f[1] * g[0]]; }
    if (Math.hypot(...n) < 1e-14) return;
    const q = { p, rgb, a: 1, n: nrm(n), amb: true, tex };
    if (tex <= M.lacquer) {
      const [A, B] = o?.span || [0, 0], qa = Math.round((A + 40) * 4), qb = Math.round((B + 40) * 4);
      q.lp = tex === M.glass ? ps.map(([sx, fz, z]) => [sx, fz + 100 * qa, z + 100 * qb]) : ps.map((v) => v.slice());
    }
    if (o?.vn) q.vn = o.vn.map(([x, y, z]) => nrm([x, -y, z]));
    out.push(q);
  };
  const box = (x0, x1, f0, f1, z0, z1, tex, rgb, skip = '') => {
    const v = (i, j, k) => [i ? x1 : x0, j ? f1 : f0, k ? z1 : z0];
    if (!skip.includes('t')) face([v(0, 0, 1), v(1, 0, 1), v(1, 1, 1), v(0, 1, 1)], tex, rgb);
    if (!skip.includes('b')) face([v(0, 0, 0), v(1, 0, 0), v(1, 1, 0), v(0, 1, 0)], tex, rgb);
    face([v(0, 0, 0), v(1, 0, 0), v(1, 0, 1), v(0, 0, 1)], tex, rgb); face([v(0, 1, 0), v(1, 1, 0), v(1, 1, 1), v(0, 1, 1)], tex, rgb);
    face([v(0, 0, 0), v(0, 1, 0), v(0, 1, 1), v(0, 0, 1)], tex, rgb); face([v(1, 0, 0), v(1, 1, 0), v(1, 1, 1), v(1, 0, 1)], tex, rgb);
  };
  // a round bar from p to q, `n` sided, with smooth sides
  const bar = (p, q, r, tex = M.metal, rgb = CHROME, n = 5, r2 = r) => {
    const d = nrm([q[0] - p[0], q[1] - p[1], q[2] - p[2]]), up = Math.abs(d[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
    const s = nrm([d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]]), t = [d[1] * s[2] - d[2] * s[1], d[2] * s[0] - d[0] * s[2], d[0] * s[1] - d[1] * s[0]];
    const at = (i) => { const a = i / n * Math.PI * 2, c = Math.cos(a), e = Math.sin(a); return [s[0] * c + t[0] * e, s[1] * c + t[1] * e, s[2] * c + t[2] * e]; };
    for (let i = 0; i < n; i++) {
      const u = at(i), v = at(i + 1), w = (o, k, rr) => [o[0] + k[0] * rr, o[1] + k[1] * rr, o[2] + k[2] * rr];
      face([w(p, u, r), w(p, v, r), w(q, v, r2), w(q, u, r2)], tex, rgb, { vn: [u, v, v, u] });
    }
  };
  const disc = (sx, fz, z, r, tex, rgb, n = 16, r0 = 0) => {
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2, b = (i + 1) / n * Math.PI * 2, P = (t, q) => [sx + Math.cos(t) * q, fz + Math.sin(t) * q, z];
      face(r0 ? [P(a, r0), P(b, r0), P(b, r), P(a, r)] : [[sx, fz, z], P(a, r), P(b, r)], tex, rgb);
    }
  };
  const ball = (sx, fz, z, r, tex, rgb, nu = 10, nv = 6) => {
    const N = (i, j) => { const a = i / nu * Math.PI * 2, b = (j / nv - 0.5) * Math.PI; return [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)]; };
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const vn = [N(i, j), N(i + 1, j), N(i + 1, j + 1), N(i, j + 1)], ps = vn.map((v) => [sx + v[0] * r, fz + v[1] * r, z + v[2] * r]);
      if (j === 0) face([ps[0], ps[2], ps[3]], tex, rgb, { vn: [vn[0], vn[2], vn[3]] }); else if (j === nv - 1) face([ps[0], ps[1], ps[2]], tex, rgb, { vn: [vn[0], vn[1], vn[2]] }); else face(ps, tex, rgb, { vn });
    }
  };
  // a handrail along `pts` ([sx, fz] corners) at height z: posts, a top rail and two wires, in chrome
  const rail = (pts, z, h = 1.05, wires = [0.36, 0.7]) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i], q = pts[i + 1], l = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.round(l / 1.5));
      for (let j = i ? 1 : 0; j <= n; j++) { const t = j / n, x = lerp(p[0], q[0], t), f = lerp(p[1], q[1], t); bar([x, f, z], [x, f, z + h], 0.018, M.metal, CHROME, 4); }
      bar([p[0], p[1], z + h], [q[0], q[1], z + h], 0.026, M.metal, CHROME, 5);
      for (const y of wires) bar([p[0], p[1], z + y], [q[0], q[1], z + y], 0.008, M.metal, CHROME, 3);
    }
  };
  const SIDES = [[-1, 'port'], [1, 'starboard']];

  // ── HER SIDE ───────────────────────────────────────────────────────────────────────────────────
  // Every window that's in her plating, by side, with the room it belongs to
  const cut = { port: [], starboard: [] };
  for (const R of Object.values(YACHT_ROOMS)) for (const w of windowsOf(R.key)) if ((w.kind === 'port' || w.kind === 'strip') && cut[w.wall]) cut[w.wall].push({ ...w, R, z0: R.z + w.y0, z1: R.z + w.y1 });
  const gateF = [YACHT_GANGWAY_FZ - 0.72, YACHT_GANGWAY_FZ + 0.72];   // the gate in her bulwark, where the ladder comes aboard
  const smooth = (s, fz, z) => {   // her side's own normal, taken across half a metre either way so no line in the table shows
    const e = 0.6, df = (hullHalfM(fz + e, z) - hullHalfM(fz - e, z)) / (2 * e), dz = (hullHalfM(fz, z + e) - hullHalfM(fz, z - e)) / (2 * e);
    return [s, -s * s * df, -dz];
  };
  const BOW = 26;   // forward of here the columns run up the stem's own rake
  const cols = [];
  {
    const set = new Set();
    for (let f = TRANSOM_FZ; f < BOW; f += 1.5) set.add(+f.toFixed(3));
    for (let f = 3.6; f <= 5.61; f += 0.4) set.add(+f.toFixed(3));
    for (let f = 20.4; f < 24.7; f += 0.5) set.add(+f.toFixed(3));
    for (const f of [-5.2, -4.75, -4.3, ...gateF, BOW]) set.add(+f.toFixed(3));
    for (const q of [...cut.port, ...cut.starboard]) { set.add(+q.a.toFixed(3)); set.add(+q.b.toFixed(3)); }
    const all = [...set].sort((a, b) => a - b), pinned = new Set([TRANSOM_FZ, BOW, ...gateF, ...cut.port.flatMap((q) => [q.a, q.b]), ...cut.starboard.flatMap((q) => [q.a, q.b])].map((x) => +x.toFixed(3)));
    // no slivers: a column that's only there for the spacing goes if a pinned one is beside it
    for (const f of all) if (pinned.has(f) || !all.some((g) => g !== f && pinned.has(g) && Math.abs(g - f) < 0.3)) cols.push(f);
  }
  const base = [KEEL_M, -0.6, 0.22, 0.36, 1.5, deckM(-1), 4, MAIN];
  const plating = (z) => (z < 0.22 ? FOUL : z < 0.36 ? SILVER : BLACK);
  for (const [s, side] of SIDES) {
    const at = (fz, z) => [s * hullHalfM(fz, z), fz, z];
    for (let i = 0; i < cols.length - 1; i++) {
      const f0 = cols[i], f1 = cols[i + 1], fm = (f0 + f1) / 2, here = cut[side].filter((q) => fm > q.a && fm < q.b), s0 = sheerM(f0), s1 = sheerM(f1);
      const zs = [...new Set([...base, ...here.flatMap((q) => [q.z0, q.z1])])].sort((a, b) => a - b), gate = fm > gateF[0] && fm < gateF[1];
      const cell = (za0, za1, zb0, zb1) => {   // from [f0 za0..za1] to [f1 zb0..zb1]
        const zm = (za0 + za1 + zb0 + zb1) / 4;
        if (here.some((q) => zm > q.z0 && zm < q.z1)) return;
        face([at(f0, za0), at(f1, zb0), at(f1, zb1), at(f0, za1)], M.lacquer, plating(zm), { vn: [smooth(s, f0, za0), smooth(s, f1, zb0), smooth(s, f1, zb1), smooth(s, f0, za1)] });
      };
      for (let j = 0; j < zs.length - 1; j++) cell(zs[j], zs[j + 1], zs[j], zs[j + 1]);
      const top = zs[zs.length - 1];
      if (gate) into(G.gate[side], () => cell(top, s0, top, s1)); else cell(top, s0, top, s1);
      // the inside of the bulwark, or of the low coaming, and the rail along the top of it
      const inward = fm > 5.6 && fm < 20.4 ? deckM(1) : MAIN, W = 0.13, IN = 0.055;
      const lay = () => {
        const a = at(f0, s0), b = at(f1, s1), x0 = s * (hullHalfM(f0, inward) - IN), x1 = s * (hullHalfM(f1, inward) - IN), n = [-s, 0, 0];
        const t0 = s * (hullHalfM(f0, s0) - IN), t1 = s * (hullHalfM(f1, s1) - IN);
        face([[x0, f0, inward], [x1, f1, inward], [t1, f1, s1], [t0, f0, s0]], M.matte, WHITE, { vn: [n, n, n, n] });
        const o0 = s * (Math.abs(a[0]) + 0.02), o1 = s * (Math.abs(b[0]) + 0.02), c0 = s * (Math.abs(a[0]) - W), c1 = s * (Math.abs(b[0]) - W);
        face([[o0, f0, s0 + 0.03], [o1, f1, s1 + 0.03], [c1, f1, s1 + 0.03], [c0, f0, s0 + 0.03]], M.teak, TEAK);
        face([[o0, f0, s0 - 0.02], [o1, f1, s1 - 0.02], [o1, f1, s1 + 0.03], [o0, f0, s0 + 0.03]], M.metal, CHROME);
        face([[c0, f0, s0 - 0.02], [c1, f1, s1 - 0.02], [c1, f1, s1 + 0.03], [c0, f0, s0 + 0.03]], M.metal, CHROME);
      };
      if (gate) into(G.gate[side], lay); else lay();
    }
    // a steel strake down her side a hand under the main deck, run out before the bow
    for (let i = 0; i < cols.length - 1; i++) { const a = cols[i], b = cols[i + 1]; if (a >= 24) break; const p = (f, z, d) => [s * (hullHalfM(f, z) + d), f, z], z0 = 5.18, z1 = 5.26; face([p(a, z0, 0.012), p(b, z0, 0.012), p(b, z1, 0.03), p(a, z1, 0.03)], M.metal, CHROME); face([p(a, z1, 0.03), p(b, z1, 0.03), p(b, z1, 0), p(a, z1, 0)], M.metal, CHROME); }
    // her bow, in columns that lean with the stem, so nothing's left standing on her centreline
    const NB = 9, f = (u, z) => lerp(BOW, stemAt(z), u), zTop = (u) => { let z = MAIN + 1.2; for (let k = 0; k < 5; k++) z = sheerM(f(u, z)); return z; };
    for (let i = 0; i < NB; i++) {
      const u0 = Math.pow(i / NB, 0.8), u1 = Math.pow((i + 1) / NB, 0.8), row = (u, j) => (j < base.length ? base[j] : zTop(u));
      for (let j = 0; j < base.length; j++) {
        const P = (u, k) => { const z = row(u, k), g = f(u, z); return [s * hullHalfM(g, z), g, z]; }, N = (u, k) => { const z = row(u, k); return smooth(s, Math.min(f(u, z), stemAt(z) - 0.62), z); };
        face([P(u0, j), P(u1, j), P(u1, j + 1), P(u0, j + 1)], M.lacquer, plating((row(u0, j) + row(u0, j + 1)) / 2), { vn: [N(u0, j), N(u1, j), N(u1, j + 1), N(u0, j + 1)] });
      }
      const T = (u, inn, z) => { const zz = zTop(u), g = f(u, zz); return [s * Math.max(0, hullHalfM(g, zz) - inn), g, z ?? zz]; };
      face([T(u0, 0.055, MAIN), T(u1, 0.055, MAIN), T(u1, 0.055), T(u0, 0.055)], M.matte, WHITE);
      const a = T(u0, -0.02), b = T(u1, -0.02), c = T(u1, 0.13), d = T(u0, 0.13), up = (p, h) => [p[0], p[1], p[2] + h];
      face([up(a, 0.03), up(b, 0.03), up(c, 0.03), up(d, 0.03)], M.teak, TEAK);
      face([up(a, -0.02), up(b, -0.02), up(b, 0.03), up(a, 0.03)], M.metal, CHROME); face([up(d, -0.02), up(c, -0.02), up(c, 0.03), up(d, 0.03)], M.metal, CHROME);
    }
    // the windows in her side: the depth of her plating round each, its glass set in, and a chrome frame
    for (const q of cut[side]) {
      const { R } = q, cs = [q.a, ...cols.filter((c) => c > q.a + 0.01 && c < q.b - 0.01), q.b];
      const skin = (fz, z, d = 0) => [s * (hullHalfM(fz, z) - d), fz, z], room = (fz, z) => { const y = (z - R.z) / DECK_H, w = roomSides(R, fz, y); return [s * (Math.abs(s < 0 ? w[0] : w[1]) + 0.1), fz, z]; };
      for (const z of [q.z0, q.z1]) for (let i = 0; i < cs.length - 1; i++) face([skin(cs[i], z), skin(cs[i + 1], z), room(cs[i + 1], z), room(cs[i], z)], M.matte, DARK);
      for (const c of [q.a, q.b]) face([skin(c, q.z0), skin(c, q.z1), room(c, q.z1), room(c, q.z0)], M.matte, DARK);
      into(roomOf(R.key), () => {
        const span = [R.fz[1], R.fz[0]], rgb = LAMP[R.key] || WARM;
        for (let i = 0; i < cs.length - 1; i++) face([skin(cs[i], q.z0, 0.05), skin(cs[i + 1], q.z0, 0.05), skin(cs[i + 1], q.z1, 0.05), skin(cs[i], q.z1, 0.05)], M.glass, rgb, { span });
        const n = q.kind === 'strip' ? Math.max(1, Math.round((q.b - q.a) / GLASS_WALL.post)) : 1;
        for (let i = 1; i < n; i++) { const c = lerp(q.a, q.b, i / n); bar(skin(c, q.z0, 0.03), skin(c, q.z1, 0.03), 0.028, M.lacquer, PANEL, 4); }
      });
      into(G.trim, () => {
        for (const z of [q.z0, q.z1]) for (let i = 0; i < cs.length - 1; i++) bar(skin(cs[i], z, -0.005), skin(cs[i + 1], z, -0.005), 0.024, M.metal, CHROME, 4);
        for (const c of [q.a, q.b]) bar(skin(c, q.z0, -0.005), skin(c, q.z1, -0.005), 0.024, M.metal, CHROME, 4);
      });
    }
    // the bulkhead that closes the fore end of the side deck, where her side becomes the house
    { const f0 = HOUSE[0].fore, h = hullHalfM(f0, MAIN), t = hullHalfM(f0, deckM(1)); face([[s * HOUSE[0].half, f0, MAIN], [s * h, f0, MAIN], [s * t, f0, deckM(1)], [s * HOUSE[0].head, f0, deckM(1)]], M.matte, WHITE); }
  }

  // ── HER TRANSOM, the glass of the beach club in it, and the platform you swim off ───────────────
  {
    const f = TRANSOM_FZ, z0 = deckM(-1), [w] = windowsOf('beach').filter((q) => q.wall === 'aft'), gx = w.b - 0.35, g0 = z0 + 0.05, g1 = z0 + 2.7, top = sheerM(f), row = [...base.filter((z) => z < g0 - 0.05), g0, g1, MAIN, top];
    const H = (z) => hullHalfM(f, z);
    for (let j = 0; j < row.length - 1; j++) {
      const a = row[j], b = row[j + 1], rgb = plating((a + b) / 2);
      if (a >= g0 - 1e-6 && b <= g1 + 1e-6) { for (const s of [-1, 1]) face([[s * gx, f, a], [s * H(a), f, a], [s * H(b), f, b], [s * gx, f, b]], M.lacquer, rgb); } else face([[-H(a), f, a], [H(a), f, a], [H(b), f, b], [-H(b), f, b]], M.lacquer, rgb);
    }
    const inn = YACHT_ROOMS.beach.fz[1] - 0.12;   // the depth of the opening, from the transom to the room
    for (const s of [-1, 1]) face([[s * gx, f, g0], [s * gx, inn, g0], [s * gx, inn, g1], [s * gx, f, g1]], M.matte, DARK);
    for (const z of [g0, g1]) face([[-gx, f, z], [gx, f, z], [gx, inn, z], [-gx, inn, z]], M.matte, DARK);
    into(roomOf('beach'), () => {
      const n = 5;
      for (let i = 0; i < n; i++) face([[lerp(-gx, gx, i / n), f + 0.06, g0], [lerp(-gx, gx, (i + 1) / n), f + 0.06, g0], [lerp(-gx, gx, (i + 1) / n), f + 0.06, g1], [lerp(-gx, gx, i / n), f + 0.06, g1]], M.glass, LAMP.beach, { span: [YACHT_ROOMS.beach.fz[1], YACHT_ROOMS.beach.fz[0]] });
      for (let i = 0; i <= n; i++) { const x = lerp(-gx, gx, i / n); bar([x, f + 0.03, g0], [x, f + 0.03, g1], 0.035, M.metal, CHROME, 4); }
    });
    // the coaming across her stern, over the pad
    face([[-H(top) + 0.05, f + 0.06, MAIN], [H(top) - 0.05, f + 0.06, MAIN], [H(top) - 0.05, f + 0.06, top], [-H(top) + 0.05, f + 0.06, top]], M.matte, WHITE);
    face([[-H(top), f - 0.02, top + 0.03], [H(top), f - 0.02, top + 0.03], [H(top), f + 0.12, top + 0.03], [-H(top), f + 0.12, top + 0.03]], M.teak, TEAK);
    // the platform: a teak shelf half a metre off the water, on two brackets, with a light under its lip
    const pz = 0.52, pa = f - 1.75, pw = 3.7, bev = 0.5;
    const lip = [[-pw, f], [-pw, pa + bev], [-pw + bev, pa], [pw - bev, pa], [pw, pa + bev], [pw, f]];
    face(lip.map(([x, g]) => [x, g, pz]), M.teak, TEAK); face(lip.map(([x, g]) => [x, g, pz - 0.2]), M.matte, DARK);
    for (let i = 0; i < lip.length - 1; i++) {
      const [p, q] = [lip[i], lip[i + 1]];
      face([[...p, pz - 0.2], [...q, pz - 0.2], [...q, pz], [...p, pz]], M.lacquer, PANEL);
      face([[p[0] * 1.002, p[1] - 0.004, pz - 0.07], [q[0] * 1.002, q[1] - 0.004, pz - 0.07], [q[0] * 1.002, q[1] - 0.004, pz - 0.035], [p[0] * 1.002, p[1] - 0.004, pz - 0.035]], M.lit, [120, 205, 235]);
    }
    into(G.trim, () => {   // the ladder from the club down to it
      for (const x of [-0.24, 0.24]) bar([x, f - 0.06, pz], [x, f - 0.06, z0 + 1.0], 0.022);
      for (let z = pz + 0.28; z < z0; z += 0.28) bar([-0.24, f - 0.06, z], [0.24, f - 0.06, z], 0.018, M.teak, TEAK, 4);
    });
  }

  // ── HER DECKS ──────────────────────────────────────────────────────────────────────────────────
  // A deck laid in strips between `outer(fz)` and whatever stands on it: `holes` are [fore, aft, port(fz), starboard(fz)]
  // that are left out, a tier of the house or a room open to the sky, which lays its own in its own group.
  const strips = (z, fore, aft, outer, holes, tex = M.teak, rgb = TEAK) => {
    const st = new Set([fore, aft]);
    for (let f = Math.ceil(aft); f < fore; f += 1.5) st.add(f);
    for (const h of holes) for (const f of [h[0], h[1]]) if (f < fore && f > aft) st.add(f);
    const fs = [...st].sort((a, b) => a - b);
    for (let i = 0; i < fs.length - 1; i++) {
      const a = fs[i], b = fs[i + 1], m = (a + b) / 2;
      if (b - a < 1e-3) continue;
      const hs = holes.filter((h) => m < h[0] && m > h[1]).sort((p, q) => p[2](m) - q[2](m));
      let L = (f) => -outer(f);
      const lay = (l, r) => { if (r(m) - l(m) > 0.004) face([[l(a), a, z], [r(a), a, z], [r(b), b, z], [l(b), b, z]], tex, rgb); };
      for (const h of hs) { lay(L, h[2]); L = h[3]; }
      lay(L, outer);
    }
  };
  const openRoom = (key) => { const R = YACHT_ROOMS[key], s = (i) => (f) => roomSides(R, Math.max(R.fz[1], Math.min(R.fz[0], f)))[i]; return [R.fz[0], R.fz[1], s(0), s(1)]; };
  const tierHole = (T) => [T.fore + 0.01, T.aft - 0.01, () => -T.half + 0.02, () => T.half - 0.02];
  // the teak of the decks you walk, each in its own room's group
  for (const R of Object.values(YACHT_ROOMS)) if (R.open) into(roomOf(R.key), () => { const h = openRoom(R.key); strips(R.z + LIFT, h[0], h[1], (f) => h[3](f), h[2](h[0]) + h[3](h[0]) > -0.01 && h[2](h[0]) + h[3](h[0]) < 0.01 ? [] : [[h[0] + 1, h[1] - 1, () => -99, h[2]]]); });
  strips(MAIN + LIFT, STEM_FZ - 0.05, TRANSOM_FZ + 0.06, (f) => Math.max(0, hullHalfM(f, MAIN) - 0.05),
    [tierHole(HOUSE[0]), [YACHT_ROOMS.suite.fz[0] + 0.06, HOUSE[0].fore, () => -99, () => 99], ...['foredeck', 'side_port', 'side_starboard', 'helipad'].map(openRoom)]);
  const U = PLATES.upper, B = PLATES.bridge, S = PLATES.sun;
  const upHalf = (f) => hullHalfM(f, deckM(1)) - (f > 5.6 ? 0.05 : 0.02), brHalf = (f) => {
    const w = f <= B.wing[0] && f >= B.wing[1] ? B.wing[2] : f > B.wing[0] && f < B.wing[0] + 0.5 ? lerp(B.wing[2], B.half, (f - B.wing[0]) / 0.5) : f < B.wing[1] && f > B.wing[1] - 0.5 ? lerp(B.wing[2], B.half, (B.wing[1] - f) / 0.5) : B.half;
    return Math.min(w, f > B.fore - 1.1 ? lerp(B.half, 3.95, Math.pow((f - B.fore + 1.1) / 1.1, 2)) : 9);
  };
  const suHalf = (f) => Math.min(S.half, f > S.fore - 1 ? lerp(S.half, 3.35, Math.pow(f - S.fore + 1, 2)) : 9);
  strips(deckM(1) + LIFT, U.fore, U.aft, upHalf, [tierHole(HOUSE[1]), openRoom('terrace')]);
  strips(deckM(2) + LIFT, B.fore, B.aft, brHalf, [[HOUSE[2].fore + 0.01, HOUSE[2].aft - 0.01, () => -HOUSE[2].half + 0.02, () => HOUSE[2].half - 0.02], openRoom('wing_port'), openRoom('wing_starboard')]);
  strips(deckM(3) + LIFT, S.fore, S.aft, suHalf, [openRoom('sundeck')]);
  // the edge of each upper deck: a black fascia with a chrome line along its top and a lit one along its foot, and a pale
  // soffit under it, in from the edge to the house below
  const edge = (k, fore, aft, outer, under, from = fore, th = 0.26) => {
    const z = deckM(k) + LIFT, fs = []; for (let f = aft; f < from - 0.2; f += Math.min(1.2, from - f)) fs.push(f); fs.push(from);
    if (from === fore) for (const e of [0.25, 0.55, 0.85]) fs.push(fore - e * 1.1);
    const F = [...new Set(fs)].sort((a, b) => a - b), band = (p, q) => {
      const up = (v, d) => [v[0], v[1], z + d], off = (v, e) => [v[0] + Math.sign(v[0]) * e, v[1], v[2]];
      face([up(p, -th), up(q, -th), up(q, -0.045), up(p, -0.045)], M.lacquer, PEARL);
      face([off(up(p, -0.045), 0.012), off(up(q, -0.045), 0.012), off(up(q, 0), 0.012), off(up(p, 0), 0.012)], M.metal, CHROME);
      face([off(up(p, -th), 0.006), off(up(q, -th), 0.006), off(up(q, -th + 0.03), 0.006), off(up(p, -th + 0.03), 0.006)], M.lit, [255, 214, 160]);
    };
    for (const s of [-1, 1]) for (let i = 0; i < F.length - 1; i++) {
      const a = F[i], b = F[i + 1], m = (a + b) / 2; band([s * outer(a), a], [s * outer(b), b]);
      const inn = under(m); face([[s * outer(a), a, z - th], [s * outer(b), b, z - th], [s * inn, b, z - th], [s * inn, a, z - th]], M.matte, SOFFIT);
    }
    for (const f of from === fore ? [aft, fore] : [aft]) band([-outer(f), f], [outer(f), f]);
  };
  edge(1, U.fore, U.aft, upHalf, (f) => (f < HOUSE[0].aft ? 0 : HOUSE[0].head), 4.9);
  edge(2, B.fore, B.aft, brHalf, (f) => (f < HOUSE[1].aft || f > HOUSE[1].fore ? 0 : HOUSE[1].head));
  edge(3, S.fore, S.aft, suHalf, (f) => (f < HOUSE[2].aft || f > HOUSE[2].fore - RAKE_M ? 0 : HOUSE[2].head));
  // the brow over the suite's screen: the upper deck's fore edge, between her sides
  { const f = U.fore, h = hullHalfM(f, deckM(1)), z = deckM(1) + LIFT; face([[-h, f, z - 0.2], [h, f, z - 0.2], [h, f, z], [-h, f, z]], M.lacquer, PEARL); face([[-h, f + 0.01, z - 0.05], [h, f + 0.01, z - 0.05], [h, f + 0.01, z], [-h, f + 0.01, z]], M.metal, CHROME); }

  // ── HER HOUSE ──────────────────────────────────────────────────────────────────────────────────
  // Every wall of glass is its room's own; what's left standing is the pillar at each bulkhead, and the ends.
  const wallOf = (T, z, y) => { const x = lerp(T.half, T.head, y / DECK_H); return x; };
  for (const T of HOUSE) {
    const z = deckM(T.deck), rooms = Object.values(YACHT_ROOMS).filter((R) => R.deck === T.deck && R.side === 'house' && !R.open).sort((a, b) => b.fz[0] - a.fz[0]);
    const foreAt = (y) => T.fore - T.rake * y / DECK_H;
    const P = (s, f, y) => [s * wallOf(T, z, y), y || T.rake ? Math.min(f, foreAt(y)) : f, z + y];
    const solid = (a, b) => { if (b - a > 0.005) for (const s of [-1, 1]) face([P(s, a, 0), P(s, b, 0), P(s, b, DECK_H), P(s, a, DECK_H)], M.lacquer, PANEL); };
    let at = T.fore;
    for (const R of rooms) { solid(R.fz[0], at); at = R.fz[1]; }
    solid(T.aft, at);
    for (const R of rooms) into(roomOf(R.key), () => {
      const [f1, f0] = R.fz, up = R.key === 'foyer' ? 0.05 : GLASS_WALL.up, top = GLASS_WALL.top, n = Math.max(1, Math.round((f1 - f0) / GLASS_WALL.post)), span = [f0, f1], rgb = LAMP[R.key] || WARM;
      for (const s of [-1, 1]) {
        const seg = (y0, y1, tex, c, o) => { for (let i = 0; i < n; i++) { const a = lerp(f0, f1, i / n), b = lerp(f0, f1, (i + 1) / n); face([P(s, a, y0), P(s, b, y0), P(s, b, y1), P(s, a, y1)], tex, c, o); } };
        seg(0, up, M.lacquer, PANEL); seg(up, top, M.glass, rgb, { span }); seg(top, DECK_H, M.lacquer, PANEL);
        for (let i = 0; i <= n; i++) { const f = lerp(f0, f1, i / n); if (T.rake && f > T.fore - T.rake) continue; bar(P(s, f, up), P(s, f, top), 0.03, M.lacquer, PANEL, 4); }
      }
      // an end that's glass: across the house, upright or raked
      const across = (f, raked, wall) => {
        const Q = (x, y) => [x * wallOf(T, z, y), raked ? foreAt(y) : f, z + y], u = raked ? GLASS_WALL.screen : wall === 'aft' || wall === 'fore' ? 0.05 : up, m = 5;
        for (let i = 0; i < m; i++) { const a = -1 + 2 * i / m, b = -1 + 2 * (i + 1) / m; face([Q(a, 0), Q(b, 0), Q(b, u), Q(a, u)], M.lacquer, PANEL); face([Q(a, u), Q(b, u), Q(b, top), Q(a, top)], M.glass, rgb, { span }); face([Q(a, top), Q(b, top), Q(b, DECK_H), Q(a, DECK_H)], M.lacquer, PANEL); }
        for (let i = 0; i <= m; i++) { const x = -1 + 2 * i / m; bar(Q(x, u), Q(x, top), 0.035, M.lacquer, PANEL, 4); }
      };
      if (R.rake) across(T.fore, true, 'fore'); else if (R.foreGlass) across(T.fore, false, 'fore');
      if (R.aftGlass) across(T.aft, false, 'aft');
    });
    const last = rooms[rooms.length - 1];
    if (!last.aftGlass) face([[-T.half, T.aft, z], [T.half, T.aft, z], [T.head, T.aft, z + DECK_H], [-T.head, T.aft, z + DECK_H]], M.lacquer, PANEL);
  }
  // the owner's screen: raked glass right across her between her own sides, looking down the foredeck
  into(roomOf('suite'), () => {
    const R = YACHT_ROOMS.suite, z = R.z, f0 = R.fz[0] + 0.08, n = 5, span = [R.fz[1], R.fz[0]], Q = (x, y) => { const f = f0 - RAKE_M * y / DECK_H; return [x * (hullHalfM(f, z + y) - 0.03), f, z + y]; };
    for (let i = 0; i < n; i++) { const a = -1 + 2 * i / n, b = -1 + 2 * (i + 1) / n; face([Q(a, 0), Q(b, 0), Q(b, GLASS_WALL.screen), Q(a, GLASS_WALL.screen)], M.lacquer, PANEL); face([Q(a, GLASS_WALL.screen), Q(b, GLASS_WALL.screen), Q(b, 2.92), Q(a, 2.92)], M.glass, LAMP.suite, { span }); }
    for (let i = 0; i <= n; i++) { const x = -1 + 2 * i / n; bar(Q(x, GLASS_WALL.screen), Q(x, 2.92), 0.035, M.lacquer, PANEL, 4); }
  });

  // ── HER RAILS ──
  into(G.trim, () => {
    for (const s of [-1, 1]) {
      const run = (h, a, b, inset = 0.1, step = 1.5) => { const ps = []; for (let f = a; f < b - 0.2; f += step) ps.push([s * (h(f) - inset), f]); ps.push([s * (h(b) - inset), b]); return ps; };
      rail(run(upHalf, U.aft + 0.08, U.fore - 0.1), deckM(1) + LIFT);
      rail(run(brHalf, B.aft + 0.08, B.fore - 0.1, 0.08, 0.9), deckM(2) + LIFT);
      rail(run(suHalf, S.aft + 0.08, S.fore - 0.1, 0.08, 1.2), deckM(3) + LIFT);
      for (const [h, f, z, i] of [[upHalf, U.aft + 0.08, deckM(1), 0.1], [upHalf, U.fore - 0.1, deckM(1), 0.1], [brHalf, B.aft + 0.08, deckM(2), 0.08], [brHalf, B.fore - 0.1, deckM(2), 0.08], [suHalf, S.aft + 0.08, deckM(3), 0.08], [suHalf, S.fore - 0.1, deckM(3), 0.08]]) if (s > 0) rail([[-(h(f) - i), f], [h(f) - i, f]], z + LIFT);
    }
    // freeing ports along the foot of her bulwark, and a net round the pad
    for (const s of [-1, 1]) {
      const slot = (a, b) => { const h = (f, z) => [s * (hullHalfM(f, z) + 0.008), f, z]; face([h(a, MAIN + 0.1), h(b, MAIN + 0.1), h(b, MAIN + 0.26), h(a, MAIN + 0.26)], M.matte, RUBBER); };
      for (const f of [-3.4, -1.2, 0.6]) slot(f - 0.35, f + 0.35);
      for (const f of [24.4, 26.4, 28.2]) slot(f - 0.3, f + 0.3);
      for (let f = -6; f > TRANSOM_FZ + 1.6; f -= 2) { const a = [s * (hullHalfM(f, 5.8) + 0.02), f, MAIN + 0.24], b = [s * (hullHalfM(f, 5.8) + 1.0), f, MAIN + 0.46]; bar(a, b, 0.02, M.metal, SILVER, 4); const f2 = f - 2; if (f2 > TRANSOM_FZ + 1.6) for (const t of [0.35, 0.68, 1]) bar(mix3(a, b, t), mix3([s * (hullHalfM(f2, 5.8) + 0.02), f2, MAIN + 0.24], [s * (hullHalfM(f2, 5.8) + 1.0), f2, MAIN + 0.46], t), t === 1 ? 0.018 : 0.007, M.metal, SILVER, 3); }
    }
  });

  // ── HER MAST ── an arch over the after end of the sun deck: two raked legs, a bridge between them, the domes, the
  // scanner's pedestal and a pole for her lights
  {
    const f0 = -1.35, z0 = deckM(3) + LIFT, zt = z0 + 3.05, rk = 0.95;
    for (const s of [-1, 1]) {
      const leg = (y) => { const t = y / 3.05, w = lerp(0.72, 0.42, t), f = f0 - rk * t, x = s * lerp(3.5, 2.75, t * t); return [[x + s * 0.13, f + w, z0 + y], [x + s * 0.13, f - w, z0 + y], [x - s * 0.1, f - w, z0 + y], [x - s * 0.1, f + w, z0 + y]]; };
      for (let j = 0; j < 4; j++) { const a = leg(3.05 * j / 4), b = leg(3.05 * (j + 1) / 4); for (let i = 0; i < 4; i++) { const k = (i + 1) % 4; face([a[i], a[k], b[k], b[i]], M.lacquer, PANEL); } }
    }
    const fb = f0 - rk; box(-2.9, 2.9, fb - 0.42, fb + 0.42, zt - 0.02, zt + 0.2, M.lacquer, PANEL);
    face([[-2.85, fb + 0.425, zt + 0.03], [2.85, fb + 0.425, zt + 0.03], [2.85, fb + 0.425, zt + 0.06], [-2.85, fb + 0.425, zt + 0.06]], M.lit, [255, 214, 160]);
    for (const s of [-1, 1]) { bar([s * 2.05, fb, zt + 0.2], [s * 2.05, fb, zt + 0.42], 0.28, M.matte, WHITE, 10, 0.4); ball(s * 2.05, fb, zt + 0.92, 0.62, M.matte, WHITE, 14, 8); }
    bar([0, fb, zt + 0.2], [0, fb, zt + 0.85], 0.17, M.lacquer, PANEL, 8, 0.12);
    G.radarAt = [0, fb, zt + 0.95];
    bar([0, fb - 0.55, zt + 0.2], [0, fb - 0.75, zt + 2.7], 0.055, M.lacquer, PANEL, 6, 0.035);
    into(G.trim, () => {
      for (const z of [1.25, 1.9]) bar([-0.62, fb - 0.55 - z * 0.08, zt + 0.2 + z], [0.62, fb - 0.55 - z * 0.08, zt + 0.2 + z], 0.022, M.metal, CHROME, 4);
      for (const s of [-1, 1]) { bar([s * 1.2, fb, zt + 0.2], [s * 1.28, fb - 0.5, zt + 3.4], 0.012, M.matte, WHITE, 3, 0.006); bar([s * 0.6, fb - 0.7, zt + 2.1], [s * 0.6, fb - 0.7, zt + 2.35], 0.05, M.matte, DARK, 6); }
    });
    into(G.radar, () => { box(-0.95, 0.95, -0.075, 0.075, 0, 0.16, M.matte, WHITE); box(-0.9, 0.9, 0.076, 0.08, 0.05, 0.11, M.lit, [220, 60, 50]); });
  }

  // ── ON HER SUN DECK, as it looks from anywhere but on it: ROOM draws the furniture when you're there ──
  into(roomOf('sundeck'), () => {
    const z = deckM(3) + LIFT, jf = 1.2;
    disc(0, jf, z + 0.42, 1.12, M.matte, SOFFIT, 18, 0.86); disc(0, jf, z + 0.34, 0.88, M.lit, [70, 178, 205], 18);
    for (let i = 0; i < 18; i++) { const a = i / 18 * Math.PI * 2, b = (i + 1) / 18 * Math.PI * 2, P = (t, y) => [Math.cos(t) * 1.12, jf + Math.sin(t) * 1.12, z + y]; face([P(a, 0), P(b, 0), P(b, 0.42), P(a, 0.42)], M.matte, WHITE); }
    for (const f of [4.4, 3.2]) for (const s of [-1, 1]) { box(s * 2.4 - 0.36, s * 2.4 + 0.36, f - 0.95, f + 0.55, z, z + 0.3, M.matte, CUSHION, 'b'); face([[s * 2.4 - 0.36, f + 0.4, z + 0.3], [s * 2.4 + 0.36, f + 0.4, z + 0.3], [s * 2.4 + 0.36, f + 0.8, z + 0.72], [s * 2.4 - 0.36, f + 0.8, z + 0.72]], M.matte, CUSHION); }
    box(-0.45, 0.45, -1.85, -0.95, z, z + 0.3, M.lacquer, PANEL, 'b');
    { const Q = YACHT_SCOPE, b = Q.bearing * Math.PI / 180, d = [Math.sin(b), Math.cos(b), Math.tan(Q.elev * Math.PI / 180)], at = (k) => [Q.sx + d[0] * k, Q.fz + d[1] * k, z + 1.22 + d[2] * k];
      bar([Q.sx, Q.fz, z], [Q.sx, Q.fz, z + 1.15], 0.05, M.metal, SILVER, 6); bar(at(-0.45), at(0.75), 0.07, M.matte, WHITE, 8, 0.085); }
  });
  // ── THE PAD'S MARKINGS ──
  into(roomOf('helipad'), () => {
    const f = -YACHT_PAD_OY * M_OY, z = MAIN + LIFT, Y = [226, 188, 74];
    disc(0, f, z + 0.004, 4.8, M.matte, [52, 56, 62], 40); disc(0, f, z + 0.012, 4.8, M.matte, WHITE, 40, 4.62); disc(0, f, z + 0.012, 2.9, M.matte, Y, 32, 2.72);
    const q = (x0, x1, a, b) => face([[x0, f + a, z + 0.012], [x1, f + a, z + 0.012], [x1, f + b, z + 0.012], [x0, f + b, z + 0.012]], M.matte, WHITE);
    q(-1.05, -0.7, -1.4, 1.4); q(0.7, 1.05, -1.4, 1.4); q(-0.7, 0.7, -0.18, 0.18);
  });

  // ── FOREDECK AND STERN GEAR ──
  into(G.trim, () => {
    const z = MAIN + LIFT, post = (x, f, h = 0.42, r = 0.1) => { bar([x, f, z], [x, f, z + h], r, M.metal, SILVER, 8); disc(x, f, z + h, r * 1.25, M.metal, SILVER, 8); };
    // the windlass forward of where you can walk, its chain to the hawse, and the crew's mushroom vents
    const wf = 29.4;
    box(-0.34, 0.34, wf - 0.3, wf + 0.3, z, z + 0.26, M.lacquer, PANEL, 'b'); bar([-0.42, wf, z + 0.44], [0.42, wf, z + 0.44], 0.2, M.metal, SILVER, 10);
    for (const s of [-1, 1]) { bar([s * 0.2, wf + 0.2, z + 0.42], [s * 0.2, wf + 1.6, z + 0.06], 0.035, M.metal, [112, 118, 126], 4); disc(s * 0.42, wf, z + 0.44, 0.01, M.metal, SILVER, 6); }
    bar([0, STEM_FZ - 0.6, z], [0, STEM_FZ - 0.35, z + 2.2], 0.03, M.metal, CHROME, 5, 0.018);
    for (const s of [-1, 1]) {
      const pair = (f, inn) => { const h = hullHalfM(f, MAIN) - inn; post(s * h, f); post(s * h, f - 0.42); };
      pair(27.6, 0.42); pair(23.2, 0.4); pair(TRANSOM_FZ + 1.3, 0.42);
      // her anchor, stowed in a pocket in the flare
      const af = 28.2, az = 3.7, H = (f, zz, d) => [s * (hullHalfM(f, zz) + d), f, zz];
      face([H(af - 0.62, az - 0.55, 0.01), H(af + 0.62, az - 0.55, 0.01), H(af + 0.62, az + 0.6, 0.01), H(af - 0.62, az + 0.6, 0.01)], M.matte, RUBBER);
      bar(H(af, az + 0.5, 0.08), H(af, az - 0.4, 0.08), 0.06, M.metal, SILVER, 5); for (const e of [-1, 1]) bar(H(af, az - 0.4, 0.08), H(af + e * 0.45, az - 0.05, 0.1), 0.055, M.metal, SILVER, 5, 0.03);
    }
    bar([0, TRANSOM_FZ + 0.16, MAIN + 0.3], [0, TRANSOM_FZ - 0.35, MAIN + 2.1], 0.028, M.teak, TEAK, 5, 0.018);   // the ensign staff
    // life rafts in their canisters, aft on the bridge deck, and the sun pads before the screen
    const zb = deckM(2) + LIFT;
    for (const s of [-1, 1]) { for (const f of [2.4, 0.9]) { bar([s * 3.86, f - 0.55, zb + 0.42], [s * 3.86, f + 0.55, zb + 0.42], 0.28, M.matte, WHITE, 10); box(s * 3.86 - 0.24, s * 3.86 + 0.24, f - 0.4, f + 0.4, zb, zb + 0.16, M.metal, SILVER, 'b'); } }
    box(-2.1, 2.1, 10.7, 12.4, zb, zb + 0.34, M.matte, CUSHION, 'b'); box(-2.1, 2.1, 10.45, 10.75, zb, zb + 0.7, M.matte, CUSHION, 'b');
  });
  // HER NAME, in steel on her transom and on each bow
  into(G.fine, () => {
    const word = 'ECHELON';
    const write = (at, h, w) => { const step = h * 6.4 / 6; [...word].forEach((ch, i) => { const x0 = (i - (word.length - 1) / 2) * step - h / 3; for (const [a, b, c, d] of LEGEND_STROKES[ch] || []) bar(at(x0 + a * h / 6, b * h / 6), at(x0 + c * h / 6, d * h / 6), w, M.metal, CHROME, 4); }); };
    write((x, y) => [x, TRANSOM_FZ - 0.02, 1.35 + y], 0.62, 0.035);
    for (const s of [-1, 1]) write((x, y) => { const f = 25.4 + s * x, z = 4.6 + y; return [s * (hullHalfM(f, z) + 0.015), f, z]; }, 0.62, 0.035);
  });
  for (const l of [G.trim, G.fine, G.radar, ...Object.values(G.rooms)]) l.noCast = true;   // (gl/propshadow.js)
  return G;
}

let BUILT = null;
export const echelonParts = () => (BUILT || (BUILT = buildEchelon()));
// Her with no power: the same faces with nothing lit behind the glass, and her light strips and her pool as the plain
// shapes they are (a pane's `lp` has its room's ends packed in it, face() above, which lacquer has no use for). Made once, the first time she goes dark.
let UNLIT = null;
function darkParts() {
  if (UNLIT) return UNLIT;
  const put = (r) => (r.tex === M.glass ? { ...r, tex: M.lacquer, rgb: [16, 20, 24], lp: r.lp.map(([a, b, c]) => [a, b - 100 * Math.round(b / 100), c - 100 * Math.round(c / 100)]) } : r.tex === M.lit ? { ...r, tex: M.matte, rgb: r.rgb.map((c) => Math.round(c * 0.16)) } : r);
  const all = (l) => { const o = l.map(put); if (l.noCast) o.noCast = true; return o; }, P = echelonParts();
  return (UNLIT = { ...P, body: all(P.body), trim: all(P.trim), fine: all(P.fine), radar: all(P.radar), rooms: Object.fromEntries(Object.entries(P.rooms).map(([k, l]) => [k, all(l)])), gate: { port: all(P.gate.port), starboard: all(P.gate.starboard) } });
}

/** Where she stands, as the solids' group matrix: her origin [x, y] in the window's tiles, her heading in radians and her
 *  ride ({ heave, roll, pitch } in tiles and radians, or null). The tilt lifts and doesn't shift, as windshield.js yachtRide
 *  says the deck you walk does. `about` turns the part round its own spindle first (the scanner). */
export function shipXf(x, y, hr, ride, about = null, turn = 0) {
  const s = Math.sin(hr), c = Math.cos(hr), r = ride ? Math.sin(ride.roll) : 0, p = ride ? Math.sin(ride.pitch) : 0;
  const m = new Float32Array([c, s, r, 0, -s, c, -p, 0, 0, 0, 1, 0, x, y, ride ? ride.heave : 0, 1]);
  if (!about) return m;
  const [ax, ay, az] = rest(about), ct = Math.cos(turn), st = Math.sin(turn), col = (i, j) => m[i] * ct + m[4 + i] * st * (j ? 0 : 1);
  const X = [0, 1, 2].map((i) => col(i, 0)), Y = [0, 1, 2].map((i) => -m[i] * st + m[4 + i] * ct);
  return new Float32Array([...X, 0, ...Y, 0, 0, 0, 1, 0, m[0] * ax + m[4] * ay + x, m[1] * ax + m[5] * ay + y, m[2] * ax + m[6] * ay + az + m[14], 1]);
}

// How far off, in tiles from her middle, each finer part is still drawn
export const ECHELON_NEAR = Object.freeze({ trim: 16, fine: 9 });

/** Draw her. `K` has the renderer's helpers: bayGroup, wire, fill, glow, lamp. `o`: x, y (window tiles), hr, ride, now, night,
 *  alpha, eye (window tiles), rooms (a Set of the ones drawn as rooms, or null), gw (the way to the pier her ladder's down to), heading, dark (no power aboard). Returns how many faces went. */
export function drawEchelon(K, o) {
  const P = o.dark ? darkParts() : echelonParts(), { x, y, hr, ride, now, night, alpha } = o, at = shipXf(x, y, hr, ride), d = Math.hypot(o.eye[0] - x, o.eye[1] - y);
  let n = 0;
  const send = (recs, xf = at) => { if (recs.length) { K.bayGroup(recs, alpha, xf); n += recs.length; } };
  send(P.body);
  for (const key in P.rooms) if (!o.rooms || !o.rooms.has(key)) send(P.rooms[key]);
  const GW = o.gw ? yachtGangway(o.heading, o.gw) : null, open = GW && GW.abeam ? (GW.s > 0 ? 'starboard' : 'port') : null;
  for (const side of ['port', 'starboard']) if (side !== open) send(P.gate[side]);
  if (d < ECHELON_NEAR.trim) { send(P.trim); send(P.radar, shipXf(x, y, hr, ride, P.radarAt, (now || 0) * 0.0021)); }
  if (d < ECHELON_NEAR.fine) send(P.fine);
  // ── what's drawn afresh: the ladder and her lines, and her lights ──
  // a point of hers, in metres, in the window's tiles
  const W = (sx, fz, z) => { const a = sx * k1, b = -fz * k1, c = z * k1; return [at[0] * a + at[4] * b + at[12], at[1] * a + at[5] * b + at[13], at[2] * a + at[6] * b + c + at[14]]; };
  if (GW) alongside(K, o, GW, W);
  if (!o.dark) lights(K, o, W, d);
  return n;
}

// Her four lines: where each is made fast aboard, where on the pier, and how far in from its edge, metres. A pier is one
// tile long and she's three, so every one of them leads in to the tile abreast of her middle: past its ends is water.
export const MOORING = Object.freeze([[27.4, 7.4, 2.4], [18, 5.4, 1.6], [TRANSOM_FZ + 1.2, -7.4, 2.4], [-12, -3.5, 1.6]]);

// Alongside: the ladder down to the pier from the gate in her bulwark, her lines and her fenders. The ladder's foot and
// the lines' far ends are on the pier, so they don't ride the swell with her; their tops do.
function alongside(K, o, GW, W) {
  const { s, abeam, toPier } = GW, { alpha, night, x, y, hr } = o, sn = Math.sin(hr), cs = Math.cos(hr);
  const toM = 1.5 * 1.72 / k1, quay = (sx, fz, z = QUAY_Z) => [x + fz * k1 * sn + sx * k1 * cs, y - fz * k1 * cs + sx * k1 * sn, z], pier = s * toPier * toM;
  // (these are flat colours, so with no power aboard it's here that the night gets them)
  const dim = o.dark ? 1 - 0.8 * Math.min(1, Math.max(0, night)) : 1, ink = (r, g, b, a) => `rgba(${Math.round(r * dim)},${Math.round(g * dim)},${Math.round(b * dim)},${a})`;
  const rope = ink(222, 212, 186, 0.95), chrome = ink(214, 222, 230, 0.98), teak = ink(150, 104, 62, 1);
  const line = (a, b) => { const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.min(a[2], b[2]) + Math.abs(a[2] - b[2]) * 0.2]; K.wire(a, m, 1.6, rope, alpha); K.wire(m, b, 1.6, rope, alpha); };
  const bit = (fz) => W(s * (hullHalfM(fz, MAIN) - 0.42), fz, MAIN + 0.4);
  for (const [aboard, ashore, inland] of MOORING) line(bit(aboard), quay(pier + s * inland, ashore));
  for (const fz of [18, 11, -1.5, -10, -17]) {
    const h = hullHalfM(fz, 2.2) + 0.2, top = W(s * (hullHalfM(fz, MAIN) + 0.02), fz, MAIN + 0.2);
    K.wire(top, W(s * h, fz, 2.6), 0.8, rope, alpha); K.wire(W(s * h, fz, 2.6), W(s * h, fz, 1.0), 7, 'rgba(24,27,32,1)', alpha);
  }
  if (!abeam) return;
  const f0 = YACHT_GANGWAY_FZ, hw = YACHT_GANGWAY_W * M_OY / 2, top = hullHalfM(f0, MAIN) + 0.05, foot = Math.abs(GW.footOx) * toM;
  const T = (k, e, h = 0) => { const sx = s * lerp(top, foot, k), fz = f0 + e * hw, a = W(sx, fz, MAIN), g = quay(sx, fz); return [g[0], g[1], lerp(a[2], g[2], k) + h * k1]; };
  const n = 20;
  for (let i = 0; i <= n; i++) { const a = i / n, b = Math.min(1, a + 0.4 / n); K.fill([T(a, -0.9), T(a, 0.9), T(b, 0.9), T(b, -0.9)], teak, alpha); }
  for (const e of [-1, 1]) {
    K.wire(T(0, e), T(1, e), 2.4, 'rgba(60,64,70,1)', alpha); K.wire(T(0, e, 0.95), T(1, e, 0.95), 1.6, chrome, alpha);
    for (let i = 0; i <= 5; i++) K.wire(T(i / 5, e), T(i / 5, e, 0.95), 1.1, chrome, alpha);
  }
  K.fill([quay(s * foot, f0 - hw, QUAY_Z + 0.002), quay(s * (foot + 1.7), f0 - hw, QUAY_Z + 0.002), quay(s * (foot + 1.7), f0 + hw, QUAY_Z + 0.002), quay(s * foot, f0 + hw, QUAY_Z + 0.002)], teak, alpha);
  if (night > 0.35 && !o.dark) { const m = T(0.5, 0); K.lamp(T(0, -1, 1.1), 0.05, '255,226,180', alpha); K.lamp(T(0, 1, 1.1), 0.05, '255,226,180', alpha); K.glow(m, '255,214,160', 8, alpha * 0.45); }
}

// Her lights: the running lights a vessel shows, the pad's, and what she throws on the water after dark
function lights(K, o, W, d) {
  const { now, night, alpha } = o, dark = Math.max(0, Math.min(1, (night - 0.2) / 0.25));
  const P = echelonParts().radarAt, top = P[2] + 1.75;
  if (Math.sin((now || 0) * 0.006) > 0) K.lamp(W(0, P[1] - 0.72, top), 0.06, '255,80,70', alpha * (0.35 + 0.65 * dark));
  if (dark <= 0) return;
  const A = alpha * dark, z = MAIN + 0.1, pad = -YACHT_PAD_OY * M_OY;
  K.lamp(W(0, P[1] - 0.68, top - 0.35), 0.07, '255,250,236', A);                              // masthead
  K.lamp(W(-3.3, 8.9, deckM(2) + 1.3), 0.07, '255,60,50', A); K.lamp(W(3.3, 8.9, deckM(2) + 1.3), 0.07, '70,255,120', A);   // sidelights
  K.lamp(W(0, TRANSOM_FZ - 0.05, MAIN + 0.25), 0.07, '255,250,236', A);                       // and her stern light
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; K.lamp(W(Math.cos(a) * 4.95, pad + Math.sin(a) * 4.95, z), 0.05, '150,255,190', A); }
  if (Math.sin((now || 0) * 0.005) > -0.3) K.lamp(W(0, pad - 5.3, MAIN + 0.4), 0.09, '255,200,120', A);
  // the spill: under water all round her stern, along her waterline, out of the saloon and down on the pad
  K.glow(W(0, TRANSOM_FZ - 2.4, 0.05), '70,190,235', 26, A * 0.55);
  for (const s of [-1, 1]) for (const f of [-17, -8, 1, 10, 19]) K.glow(W(s * (hullHalfM(f, 0) + 0.9), f, 0.05), '80,180,225', 12, A * 0.3);
  K.glow(W(0, pad, MAIN + 0.2), '255,214,150', 16, A * 0.3);
  if (d < 40) { K.glow(W(0, 26, MAIN + 0.4), '255,206,150', 12, A * 0.32); K.glow(W(0, 1.2, deckM(3) + 0.5), '110,205,235', 9, A * 0.4); }
}
