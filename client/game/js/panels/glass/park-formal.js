// The formal park dressings: a tiered fountain, a parterre, a pergola walk and a paved forecourt.
//
// They're four more of a park tile's dressings (`park_feature` on a `park` terrain tile), built from
// the same kit as the grove and the pond in windshield.js (`parkGeom` for the solids, `drawParkTile`
// for the ground paint), so both renderers draw them and gl/solids.js keeps each tile as one
// retained group. They're the kept, set-piece end of a park: stone, clipped hedges and gilt, the
// grounds of a building that wants to be looked at. The Hughson Coliseum's gardens and plaza were
// the first (docs/proposals/hughson-gardens.md), but nothing here knows that.
//
// ⚠ THE FORECOURT IS LAID FROM A FOCUS, NOT FROM ITS TILE. Its rings, rays, lamps, benches and flags
// are placed round one point (`flags.park_focus`, the door a plaza fronts), and each tile draws only
// the part that falls on it, clipped to its square. That's what lets five tiles of paving read as one
// sunburst from a gate. `fo` is the focus from the tile's centre in tiles, x east and y south; with no
// focus it's half a tile north, so a lone forecourt tile still draws a whole half-sun on its north edge.
//
// ⚠ NO RENDERER IMPORTS. The caller hands over its kit: `K` the facet builders from parkGeom, `P` the
// ground painters from drawParkTile. Tile-local, the tile spanning ±0.5, z up, a tile about 17.6 m.

// ⚠ Append only: windshield.js numbers them from 5, and its caches key 8 and up on the focus.
export const FORMAL_FEATURES = ['fountain', 'parterre', 'pergola', 'forecourt', 'statue'];

const LIME = [214, 204, 180], LIME_DK = [172, 162, 142], LIME_LT = [228, 220, 200];
const GRANITE = [98, 96, 104], BRONZE = [150, 100, 58], GILT = [230, 186, 84];
const YEW = [40, 84, 48], BOX = [58, 102, 52], TIMBER = [112, 82, 56];

const DEFAULT_FOCUS = [0, -0.5];
const focusOf = (fo) => (Array.isArray(fo) && Number.isFinite(+fo[0]) && Number.isFinite(+fo[1])) ? [+fo[0], +fo[1]] : DEFAULT_FOCUS;
export const focusKey = (fo) => { const f = focusOf(fo); return Math.round(f[0] * 100) + ',' + Math.round(f[1] * 100); };

// ── THE FORECOURT'S LAYOUT, IN THE FOCUS'S FRAME ─────────────────────────────
// x across the front, y away from it. Every row repeats outward without end, so the plaza can be
// any width and any tile of it draws the right piece.
const RINGS = [0.75, 1.3, 1.95, 2.6, 3.25, 3.9];
const LAMPS = [], BENCHES = [], PLANTERS = [[-0.4, 0.88], [0.4, 0.88]], FLAGS = [], BOLLARDS = [];
for (let k = 0; k < 6; k++) for (const s of [-1, 1]) {
  LAMPS.push([s * (k + 0.75), 0.8]);
  if (k) BENCHES.push([s * (k + 0.25), 0.86]);
}
// The processional walk out from the door: banners down both sides of it, and bollards across its
// far end to keep the traffic off.
for (const y of [1.22, 1.5, 1.78]) for (const s of [-1, 1]) FLAGS.push([s * 0.36, y]);
for (let i = -2; i <= 2; i++) BOLLARDS.push([i * 0.15, 1.95]);

// From the focus's frame to the tile's: the focus is `f` from the centre, and y away from the door is
// y south, which is the way every plaza on the map is built so far.
const toTile = (f, [x, y]) => [f[0] + x, f[1] + y];
const onTile = ([x, y], m = 0.47) => Math.abs(x) <= m && Math.abs(y) <= m;

// Sutherland-Hodgman against the tile square. A convex polygon stays convex, so groundPoly's fan
// stays exact.
function clipSquare(pts, h = 0.5) {
  let out = pts;
  for (const [ax, sgn] of [[0, 1], [0, -1], [1, 1], [1, -1]]) {
    const inside = (p) => sgn * p[ax] <= h;
    const src = out; out = [];
    for (let i = 0; i < src.length; i++) {
      const a = src[i], b = src[(i + 1) % src.length];
      const ia = inside(a), ib = inside(b);
      if (ia) out.push(a);
      if (ia !== ib) {
        const t = (sgn * h - a[ax]) / (b[ax] - a[ax]);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    if (out.length < 3) return null;
  }
  return out;
}

// The forecourt's paving as polygons on this tile: [{ p, k }], where `k` names the stone. Cached per
// focus, because it's trig and clipping and it never changes.
const PAVE_CACHE = new Map();
function forecourtPaving(fo) {
  const key = focusKey(fo);
  let hit = PAVE_CACHE.get(key);
  if (hit) return hit;
  const f = focusOf(fo), out = [];
  const put = (rel, k) => { const c = clipSquare(rel.map((p) => toTile(f, p))); if (c) out.push({ p: c, k }); };
  const at = (r, t) => [Math.sin(t) * r, Math.cos(t) * r];
  // The rings: granite bands round the door, in arcs of three degrees.
  for (const r of RINGS) {
    const w = 0.018;
    for (let i = -30; i < 30; i++) {
      const t0 = i * Math.PI / 60, t1 = (i + 1) * Math.PI / 60;
      put([at(r - w, t0), at(r - w, t1), at(r + w, t1), at(r + w, t0)], 'ring');
    }
  }
  // The rays: paler courses out from the door every ten degrees, in pieces so each stays small.
  for (let i = -8; i <= 8; i++) {
    const t = i * Math.PI / 18, c = Math.cos(t), s = Math.sin(t), w = 0.007;
    for (let r = 0.5; r < 4.6; r += 0.25) {
      const r1 = r + 0.25;
      put([[s * r - c * w, c * r + s * w], [s * r1 - c * w, c * r1 + s * w], [s * r1 + c * w, c * r1 - s * w], [s * r + c * w, c * r - s * w]], 'ray');
    }
  }
  // The sun at the door: a bronze half-disc on the threshold and gilt rays out of it, the gate's own
  // sun laid in the paving.
  const SUN = [];
  for (let i = 0; i <= 16; i++) SUN.push(at(0.3, -Math.PI / 2 + i * Math.PI / 16));
  put([[0, 0], ...SUN], 'sun');
  for (let i = 0; i < 9; i++) {
    const t = -Math.PI / 2 + (i + 0.5) * Math.PI / 9, half = Math.PI / 40, R = i % 2 ? 0.44 : 0.54;
    put([at(0.3, t - half), at(R, t), at(0.3, t + half)], 'gilt');
  }
  if (PAVE_CACHE.size > 64) PAVE_CACHE.clear();
  out.lights = LAMPS.map((p) => toTile(f, p)).filter((p) => onTile(p));
  PAVE_CACHE.set(key, out);
  return out;
}

// ── THE SOLIDS ───────────────────────────────────────────────────────────────
export function formalParkGeom(feature, K, fo) {
  const { face, box, lathe, ringWall, tree, shrub, bench, spike, leafMass, lod, night, jets, teams } = K;
  const lit = night > 0.3;
  const WATER = night ? [26, 50, 70] : [92, 148, 168];
  const JET = lit ? [150, 196, 240] : [214, 232, 240];
  // A swept moulding round (x, y): `prof` is [[r, z], ...] walked with the stone on its LEFT (r out,
  // z up), so it can turn back in over a coping and down an inside face, which a lathe can't. Each
  // band's normal is turned away from a point just inside the stone. `n` 8 makes it octagonal.
  const sweep = (x, y, prof, n, rgb, o = {}) => {
    const ph = o.ph || 0;
    for (let i = 0; i + 1 < prof.length; i++) {
      const [r0, z0] = prof[i], [r1, z1] = prof[i + 1];
      const dr = r1 - r0, dz = z1 - z0, dl = Math.hypot(dr, dz) || 1;
      const ri = (r0 + r1) / 2 - dz / dl * 0.002, zi = (z0 + z1) / 2 + dr / dl * 0.002;
      const col = o.cols ? o.cols[i] || rgb : rgb;
      for (let k = 0; k < n; k++) {
        const a0 = ph + k / n * Math.PI * 2, a1 = ph + (k + 1) / n * Math.PI * 2, am = (a0 + a1) / 2;
        const P = (a, r, z) => [x + Math.cos(a) * r, y + Math.sin(a) * r, z];
        const t = o.tone ? 0.94 + K.q(500 + k * 3 + i) * 0.1 : 1;
        face([P(a0, r0, z0), P(a1, r0, z0), P(a1, r1, z1), P(a0, r1, z1)], [col[0] * t, col[1] * t, col[2] * t], P(am, ri * Math.cos(Math.PI / n), zi));
      }
    }
  };
  // A clipped yew cone in a moulded stone planter: a plinth, the box, a cornice, the soil, and the
  // yew in tiers that a gardener's shears left a little uneven.
  const cone = (x, y, s = 1) => {
    box(x, y, 0.044 * s, 0.044 * s, 0, 0.006 * s, 0, LIME_DK);
    box(x, y, 0.039 * s, 0.039 * s, 0.006 * s, 0.028 * s, 0, LIME);
    box(x, y, 0.043 * s, 0.043 * s, 0.028 * s, 0.033 * s, 0, LIME_LT);
    box(x, y, 0.036 * s, 0.036 * s, 0.033 * s, 0.034 * s, 0, [70, 54, 40]);
    if (lod) { lathe(x, y, [[0.03 * s, 0.034 * s], [0.034 * s, 0.058 * s], [0, 0.19 * s]], 5, YEW, { jit: 0.18 }); return; }
    const k = Math.round((x + 2) * 97 + (y + 2) * 61);
    lathe(x, y, [[0.024 * s, 0.034 * s], [0.035 * s, 0.05 * s], [0.033 * s, 0.07 * s], [0.03 * s, 0.085 * s], [0.026 * s, 0.1 * s],
      [0.024 * s, 0.112 * s], [0.019 * s, 0.13 * s], [0.016 * s, 0.142 * s], [0.01 * s, 0.163 * s], [0.004 * s, 0.182 * s], [0, 0.192 * s]],
      12, YEW, { jit: 0.22, wob: 0.07, ws: k * 0.13, ph: k });
  };
  // A flat gilt diamond in a vertical plane, both faces: one ray of a sunburst. `ax` 0 is the plane
  // facing north and south, 1 the one facing east and west.
  const ray = (cx, cy, cz, ang, r0, r1, w, ax) => {
    const pt = (r, side) => {
      const u = Math.cos(ang) * r - Math.sin(ang) * side, z = cz + Math.sin(ang) * r + Math.cos(ang) * side;
      return ax ? [cx, cy + u, z] : [cx + u, cy, z];
    };
    const P = [pt(r0, 0), pt((r0 + r1) / 2, w), pt(r1, 0), pt((r0 + r1) / 2, -w)];
    const n = ax ? [0.01, 0, 0] : [0, 0.01, 0];
    face(P, GILT, [cx - n[0], cy - n[1], cz]);
    face(P.slice().reverse(), GILT, [cx + n[0], cy + n[1], cz]);
  };
  const sunburst = (x, y, z, r) => {
    lathe(x, y, [[0, z - r * 0.36], [r * 0.25, z - r * 0.3], [r * 0.36, z], [r * 0.25, z + r * 0.3], [0, z + r * 0.36]], lod ? 5 : 8, GILT);
    if (lod) return;
    for (const ax of [0, 1]) for (let i = 0; i < 12; i++) ray(x, y, z, i * Math.PI / 6, r * 0.38, r * (i % 2 ? 0.8 : 1), r * 0.11, ax);
  };
  // A water jet: up from a nozzle and down to where it lands, as two blades.
  const jet = (x0, y0, z0, xa, ya, za, x1, y1, z1, w = 0.005) => {
    const o = lit ? { emis: 1 } : {};
    spike(x0, y0, w, z0, xa, ya, za, JET, o);
    spike(xa, ya, w * 0.8, za, x1, y1, z1, JET, o);
  };
  // ⚠ THE WATER IS ITS OWN CALL. With `jets` (a clock in ms) only the moving water is built, every
  // frame and never cached; without it everything but the water is, once.
  if (jets != null) {
    // The water is self-lit day and night: lit as stone, a ribbon turned from the sun went slate grey.
    if (feature === 'fountain') fountainWaterAt(face, spike, jets, lod, night);
    else if (feature === 'forecourt') bannerCloth(face, focusOf(fo), jets / 1000, lod, teams);
    return;
  }
  switch (feature) {
    case 'fountain': {   // A stepped octagonal basin, two tiers, a gilt sun on top; yews and benches round it
      // The basin: a chamfered plinth, a panelled wall, a bead under a coping that rolls over and
      // drops inside to the water. ⚠ THE COPING'S TOP IS WHERE A PLAYER STANDS (parkTopAt) and the
      // inner face goes below the water line (POND_WZ), so the water meets stone, not air.
      if (lod) {
        sweep(0, 0, [[0.38, 0], [0.38, 0.01], [0.366, 0.012], [0.366, 0.052], [0.312, 0.052], [0.312, 0.02]], 8, LIME,
          { cols: [LIME_DK, LIME_DK, LIME, LIME_LT, LIME_DK] });
      } else {
        sweep(0, 0, [[0.386, 0], [0.386, 0.007], [0.374, 0.011], [0.366, 0.013], [0.366, 0.038], [0.373, 0.04], [0.378, 0.045],
          [0.376, 0.05], [0.37, 0.054], [0.318, 0.054], [0.311, 0.05], [0.309, 0.044], [0.309, 0.02]], 8, LIME,
          { tone: 1, cols: [LIME_DK, LIME_DK, LIME_DK, LIME, LIME_DK, LIME_LT, LIME_LT, LIME_LT, LIME_LT, LIME_LT, LIME, LIME_DK] });
        // A raised panel on each face of the wall: a pale frame and a field a little proud of it.
        for (let k = 0; k < 8; k++) {
          const am = (k + 0.5) / 8 * Math.PI * 2, c = Math.cos(am), s = Math.sin(am), ap = 0.366 * Math.cos(Math.PI / 8) + 0.0015;
          const P = (u, z, d = 0) => [c * (ap + d) - s * u, s * (ap + d) + c * u, z];
          const w = 0.1, z0 = 0.018, z1 = 0.034;
          face([P(-w, z0), P(w, z0), P(w, z1), P(-w, z1)], LIME_LT, [0, 0, 0.026]);
          face([P(-w + 0.007, z0 + 0.003, 0.001), P(w - 0.007, z0 + 0.003, 0.001), P(w - 0.007, z1 - 0.003, 0.001), P(-w + 0.007, z1 - 0.003, 0.001)],
            [LIME_DK[0] * 0.94, LIME_DK[1] * 0.94, LIME_DK[2] * 0.94], [0, 0, 0.026]);
        }
      }
      const N = lod ? 8 : 20;
      // The pedestal: a baluster on a square-cornered foot, standing in the water.
      lathe(0, 0, [[0.082, 0.02], [0.082, 0.032], [0.072, 0.038], [0.064, 0.042], [0.064, 0.05], [0.052, 0.058], [0.043, 0.074],
        [0.05, 0.09], [0.057, 0.1], [0.044, 0.106], [0.032, 0.112]], N, LIME, { jit: 0.05 });
      // The great bowl: gadrooned underneath, a scalloped rolled lip, full to the brim.
      lathe(0, 0, [[0.032, 0.112], [0.076, 0.117], [0.112, 0.127], [0.136, 0.139], [0.148, 0.147], [0.147, 0.153], [0.14, 0.156]],
        lod ? 12 : 36, LIME, { capRgb: WATER, flute: 0.045, lobes: 12 });
      lathe(0, 0, [[0.03, 0.156], [0.024, 0.166], [0.018, 0.184], [0.016, 0.192], [0.024, 0.198], [0.019, 0.21]], N, LIME_LT);
      // The upper bowl, and a gilt finial with the sun on it.
      lathe(0, 0, [[0.019, 0.21], [0.046, 0.214], [0.07, 0.222], [0.082, 0.23], [0.081, 0.235], [0.075, 0.237]],
        lod ? 10 : 30, LIME, { capRgb: WATER, flute: 0.05, lobes: 10 });
      lathe(0, 0, [[0.014, 0.237], [0.018, 0.245], [0.011, 0.253], [0.014, 0.262], [0.008, 0.272], [0.004, 0.282], [0, 0.284]], lod ? 6 : 12, GILT);
      sunburst(0, 0, 0.3, 0.06);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) cone(sx * 0.42, sy * 0.42);
      bench(0.445, 0, Math.PI);
      bench(-0.445, 0, 0);
      break;
    }
    case 'parterre': {   // Four beds of fanned box hedge round a gilt-tipped obelisk
      const B0 = 0.045, B1 = 0.4, HT = 0.03, TH = 0.011;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        const mid = (B0 + B1) / 2, half = (B1 - B0) / 2;
        box(sx * mid, sy * B1, half + TH, TH, 0, HT, 0, BOX, { jit: 0.14 });
        box(sx * mid, sy * B0, half + TH, TH, 0, HT, 0, BOX, { jit: 0.14 });
        box(sx * B1, sy * mid, TH, half, 0, HT, 0, BOX, { jit: 0.14 });
        box(sx * B0, sy * mid, TH, half, 0, HT, 0, BOX, { jit: 0.14 });
        // The fan: three hedges out from the bed's inner corner, the sun again.
        for (const t of [Math.PI / 8, Math.PI / 4, Math.PI * 3 / 8]) {
          const L = (B1 - B0) / Math.max(Math.cos(t), Math.sin(t)), dx = sx * Math.cos(t), dy = sy * Math.sin(t);
          box(sx * B0 + dx * L / 2, sy * B0 + dy * L / 2, L / 2 - 0.012, TH * 0.75, 0, HT * 0.8, Math.atan2(dy, dx), BOX, { jit: 0.14 });
        }
        cone(sx * B1, sy * B1, 0.75);
      }
      box(0, 0, 0.05, 0.05, 0, 0.02, 0, LIME_DK);
      box(0, 0, 0.037, 0.037, 0.02, 0.038, 0, LIME);
      lathe(0, 0, [[0.021, 0.038], [0.014, 0.235]], 4, LIME_LT, { ph: Math.PI / 4 });
      lathe(0, 0, [[0.014, 0.235], [0, 0.268]], 4, GILT, { ph: Math.PI / 4 });
      bench(0.445, 0, Math.PI);
      bench(-0.445, 0, 0);
      break;
    }
    case 'pergola': {   // A pergola walk north to south: stone piers, timber over, wisteria hanging
      const PX = 0.14, YS = [-0.375, -0.125, 0.125, 0.375];
      for (const sx of [-1, 1]) {
        for (const y of YS) {
          box(sx * PX, y, 0.026, 0.026, 0, 0.022, 0, LIME_DK);
          box(sx * PX, y, 0.019, 0.019, 0.022, 0.172, 0, LIME);
          box(sx * PX, y, 0.026, 0.026, 0.172, 0.186, 0, LIME_LT);
        }
        box(sx * PX, 0, 0.012, 0.49, 0.186, 0.2, 0, TIMBER);
      }
      for (let i = 0, n = lod ? 7 : 13; i < n; i++) {
        const y = -0.45 + i * 0.9 / (n - 1);
        box(0, y, 0.19, 0.0065, 0.2, 0.211, 0, TIMBER);
      }
      // Wisteria along the top, and its flowers hanging through.
      const LEAF = [70, 118, 60], FLOWER = [168, 128, 206];
      for (const sx of [-1, 1]) for (let i = 0, n = lod ? 3 : 6; i < n; i++) {
        const y = -0.42 + (i + K.q(300 + i + (sx > 0 ? 10 : 0)) * 0.6) * 0.84 / n, x = sx * (PX - 0.02 + K.q(320 + i) * 0.05);
        if (lod) { lathe(x, y, [[0.03, 0.205], [0.045, 0.218], [0.03, 0.236], [0, 0.242]], 5, LEAF, { jit: 0.24, under: 1, ph: i }); continue; }
        leafMass(x, y, 0.203, 0.046, 0.042, LEAF, 330 + i * 7 + (sx > 0 ? 3 : 0), { under: 1, lobes: 2, tufts: 10 });
        // Racemes: each a hanging bunch, fat and pale where it starts and a deep purple at its tip.
        for (let j = 0; j < 7; j++) {
          const kq = 340 + i * 5 + j + (sx > 0 ? 40 : 0), hx = x + (K.q(kq) - 0.5) * 0.07, hy = y + (K.q(kq + 100) - 0.5) * 0.07;
          const L = 0.04 + K.q(kq + 200) * 0.035, sw = (K.q(kq + 300) - 0.5) * 0.006;
          for (let g = 0; g < 3; g++) {
            const za = 0.205 - L * g / 3, zb = 0.205 - L * (g + 1) / 3, d = 0.88 - g * 0.16;
            spike(hx + sw * g / 3, hy, 0.0055 * (1 - g * 0.28), za, hx + sw * (g + 1) / 3, hy, zb, [FLOWER[0] * d, FLOWER[1] * (d - 0.06), FLOWER[2] * (d + 0.04)], { jit: 0.15 });
          }
        }
      }
      // Lavender along both edges of the walk: a grey-green mound and its flower spikes standing out of it.
      if (!lod) for (const sx of [-1, 1]) for (let i = 0; i < 12; i++) {
        const lx = sx * 0.14, ly = -0.43 + i * 0.078, kq = 600 + i + (sx > 0 ? 20 : 0);
        lathe(lx, ly, [[0.016, 0], [0.021, 0.006], [0.019, 0.012], [0.012, 0.017], [0, 0.019]], 9, [112, 136, 98], { jit: 0.16, wob: 0.06, ws: kq * 0.7 });
        for (let j = 0; j < 11; j++) {
          const a = j * 2.39996 + K.q(kq) * 3, r = 0.016 * Math.sqrt((j + 0.5) / 11), h = 0.027 + K.q(kq + j * 11) * 0.008 - r * 0.3;
          spike(lx + Math.cos(a) * r * 0.8, ly + Math.sin(a) * r * 0.8, 0.0022, 0.012, lx + Math.cos(a) * r * 1.15, ly + Math.sin(a) * r * 1.15, h,
            j % 2 ? [150, 124, 190] : [126, 100, 170], { jit: 0.12 });
        }
      }
      bench(0.098, 0, Math.PI);
      bench(-0.098, 0, 0);
      for (const sx of [-1, 1]) {
        tree(sx * 0.35, -0.22, 0.95, sx > 0 ? 401 : 411);
        shrub(sx * 0.36, 0.2, 0.034, BOX);
        shrub(sx * 0.4, 0.34, 0.028, YEW);
      }
      break;
    }
    case 'forecourt': {   // The plaza's furniture, from its focus
      const f = focusOf(fo);
      for (const p of LAMPS) {
        const [x, y] = toTile(f, p);
        if (!onTile([x, y])) continue;
        // A deco lamp standard: stepped granite base, a fluted bronze shaft, a tall ribbed torch and
        // a gilt crown. Taller than the park's lamp, because a plaza is lit for a crowd.
        box(x, y, 0.024, 0.024, 0, 0.014, 0, GRANITE);
        box(x, y, 0.017, 0.017, 0.014, 0.034, 0, GRANITE);
        lathe(x, y, [[0.009, 0.034], [0.0065, 0.25], [0.011, 0.258]], lod ? 4 : 8, BRONZE);
        const GL = lit ? [255, 222, 160] : [222, 220, 200];
        lathe(x, y, [[0.011, 0.258], [0.017, 0.28], [0.017, 0.33], [0.011, 0.345]], lod ? 4 : 8, GL, lit ? { emis: 1 } : {});
        lathe(x, y, [[0.013, 0.345], [0.004, 0.362], [0, 0.372]], 6, GILT);
      }
      for (const p of BENCHES) {
        const [x, y] = toTile(f, p);
        if (onTile([x, y], 0.42)) bench(x, y, -Math.PI / 2);
      }
      for (const p of PLANTERS) {
        const [x, y] = toTile(f, p);
        if (!onTile([x, y], 0.44)) continue;
        box(x, y, 0.05, 0.05, 0, 0.024, 0, GRANITE);
        box(x, y, 0.042, 0.042, 0.024, 0.05, 0, LIME);
        shrub(x, y, 0.04, BOX);
        if (!lod) lathe(x, y, [[0.012, 0.06], [0.014, 0.1], [0, 0.17]], 6, YEW, { jit: 0.18 });
      }
      for (let i = 0; i < FLAGS.length; i++) {
        const [x, y] = toTile(f, FLAGS[i]);
        if (!onTile([x, y], 0.48)) continue;
        lathe(x, y, [[0.012, 0], [0.012, 0.012], [0.006, 0.014], [0.0045, 0.42]], lod ? 4 : 6, BRONZE);
        lathe(x, y, [[0.007, 0.42], [0.007, 0.43], [0, 0.442]], 5, GILT);
        // The banner hangs off an arm toward the walk, flat to anyone walking up it, both faces.
        const out = FLAGS[i][0] > 0 ? -1 : 1, x1 = x + out * 0.075;
        box(x + out * 0.04, y, 0.04, 0.003, 0.398, 0.404, 0, BRONZE);
        // The cloth moves, so it's built with the fountain's water (bannerCloth), not here.
      }
      for (const p of BOLLARDS) {
        const [x, y] = toTile(f, p);
        if (onTile([x, y], 0.49)) lathe(x, y, [[0.012, 0], [0.011, 0.05], [0.014, 0.054], [0.01, 0.064], [0, 0.07]], lod ? 5 : 8, BRONZE);
      }
      break;
    }
    case 'statue': {   // A bronze on a granite plinth, facing the focus: hat in one hand, the other raised
      const f = focusOf(fo), ang = Math.atan2(f[1], f[0]);
      const fx = Math.cos(ang), fy = Math.sin(ang), ax = -fy, ay = fx;
      const at = (fw, sd) => [fx * fw + ax * sd, fy * fw + ay * sd];
      // The circle round it: a granite kerb, and yews in planters on the diagonals.
      ringWall(0, 0, 0.3, 0.285, 0, 0.012, lod ? 12 : 24, GRANITE);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) cone(sx * 0.4, sy * 0.4, 0.85);
      // The plinth: two steps, a die and a cornice.
      box(0, 0, 0.075, 0.075, 0, 0.014, ang, GRANITE);
      box(0, 0, 0.062, 0.062, 0.014, 0.028, ang, GRANITE);
      box(0, 0, 0.046, 0.046, 0.028, 0.15, ang, [84, 82, 90]);
      box(0, 0, 0.052, 0.052, 0.15, 0.162, ang, GRANITE);
      const Z = 0.162;
      // The legs, and the shoes rubbed gold at the toes.
      for (const sd of [-0.009, 0.009]) {
        const [lx, ly] = at(0, sd);
        box(lx, ly, 0.0065, 0.0065, Z, Z + 0.052, ang, BRONZE);
        const [tx, ty] = at(0.008, sd);
        box(tx, ty, 0.007, 0.005, Z, Z + 0.006, ang, GILT);
      }
      // The frock coat, the shoulders and the head.
      lathe(0, 0, [[0.021, Z + 0.042], [0.02, Z + 0.07], [0.017, Z + 0.1]], lod ? 6 : 10, BRONZE);
      lathe(0, 0, [[0.017, Z + 0.1], [0.021, Z + 0.105], [0.008, Z + 0.112]], lod ? 6 : 10, BRONZE);
      lathe(0, 0, [[0.006, Z + 0.112], [0.0095, Z + 0.118], [0.0095, Z + 0.128], [0, Z + 0.134]], lod ? 6 : 10, BRONZE);
      // The right arm raised toward the stands, the left down with the hat in its hand.
      const [s1x, s1y] = at(0, 0.018), [h1x, h1y] = at(0.014, 0.032);
      spike(s1x, s1y, 0.0055, Z + 0.1, h1x, h1y, Z + 0.152, BRONZE);
      const [s2x, s2y] = at(0, -0.018), [h2x, h2y] = at(0.006, -0.026);
      spike(s2x, s2y, 0.0055, Z + 0.1, h2x, h2y, Z + 0.058, BRONZE);
      lathe(h2x, h2y, [[0.013, Z + 0.05], [0.013, Z + 0.053], [0.0075, Z + 0.053], [0.0075, Z + 0.066], [0, Z + 0.066]], lod ? 6 : 10, BRONZE);
      // Two benches facing him.
      const [b1x, b1y] = at(0.38, 0.16), [b2x, b2y] = at(0.38, -0.16);
      bench(b1x, b1y, ang + Math.PI);
      bench(b2x, b2y, ang + Math.PI);
      break;
    }
  }
}

// ── THE BANNERS IN THE WIND, AT TIME `t` SECONDS ─────────────────────────────
// Each banner hangs from its arm and ripples across the walk: a wave runs out from the pole, growing
// toward the free edge, with gusts that swell and fade. Every banner has its own phase, so they don't
// move in step. A pure function of the clock, as the fountain is.
function bannerCloth(face, f, t, lod, teams) {
  const COLS = [[152, 34, 44], [28, 84, 104]];
  const N = lod ? 2 : 6;
  for (let i = 0; i < FLAGS.length; i++) {
    const [x, y] = toTile(f, FLAGS[i]);
    if (!onTile([x, y], 0.48)) continue;
    const out = FLAGS[i][0] > 0 ? -1 : 1, xa = x + out * 0.008, x1 = x + out * 0.075;
    // On a game night the home club's banners down the left of the walk and the visitors' down
    // the right, each with its trim for the band; otherwise the plaza's own red and teal.
    const club = teams ? teams[FLAGS[i][0] < 0 ? 0 : 1] : null;
    const col = club ? club[0] : COLS[i % 4 < 2 ? 0 : 1], band = club ? club[1] || GILT : GILT;
    const ph = i * 1.7 + FLAGS[i][1] * 3.1;
    const gust = 0.65 + 0.35 * Math.sin(t * 0.37 + ph * 0.5) * Math.sin(t * 0.23 + ph);
    // The cloth's sideways throw at fraction u out from the pole and height z: none at the pole,
    // the most at the free edge, the bottom swinging a little wider than the top.
    const dy = (u, z) => gust * 0.018 * u * (Math.sin(u * 4.2 - t * 3.4 + ph) + 0.35 * Math.sin(u * 9 - t * 6.1 + ph * 2))
      + gust * 0.01 * u * (0.4 - z) * 6 * Math.sin(t * 1.1 + ph);
    const lift = (u) => gust * 0.006 * u * Math.sin(u * 3 - t * 2.6 + ph);
    const at = (u, z) => [xa + (x1 - xa) * u, y + dy(u, z), z + lift(u)];
    // The bottom edge: square at the pole and the free edge, coming to a point in the middle.
    const bot = (u) => 0.24 - 0.025 * (1 - Math.abs(u - 0.5) * 2);
    for (let k = 0; k < N; k++) {
      const u0 = k / N, u1 = (k + 1) / N, um = (u0 + u1) / 2;
      const P = [at(u0, 0.396), at(u1, 0.396), at(u1, bot(u1)), at(u0, bot(u0))];
      const c = at(um, 0.3);
      face(P, col, [c[0], c[1] + 0.01, c[2]]);
      face(P.slice().reverse(), col, [c[0], c[1] - 0.01, c[2]]);
      if (!lod) {
        const g0 = Math.max(u0, 0.06), g1 = Math.min(u1, 0.94);
        if (g1 <= g0) continue;
        const G = [at(g0, 0.37), at(g1, 0.37), at(g1, 0.358), at(g0, 0.358)];
        const cg = at((g0 + g1) / 2, 0.364);
        face(G, band, [cg[0], cg[1] + 0.012, cg[2]]);
        face(G.slice().reverse(), band, [cg[0], cg[1] - 0.012, cg[2]]);
      }
    }
  }
}

// ── THE FOUNTAIN'S WATER, AT TIME `t` SECONDS ─────────────────────────────────
// The rim jets arch in to the basin in a chase round the ring, each rising and falling on its own
// beat, with slugs of water running down the arc; both bowls overflow in curtains. A pure function
// of the clock, so every viewer sees the same water.
// `jets` is the clock in ms. The water is self-lit, so its colour takes the night here.
export function fountainWaterAt(face, spike, jets, lod, night) {
  fountainWater(face, spike, jets / 1000, lod, { emis: 1 }, night > 0.3 ? [150, 196, 240] : [196 * (1 - night), 216 * (1 - 0.9 * night), 226 * (1 - 0.8 * night)]);
}
function fountainWater(face, spike, t, lod, o, JET) {
  const TAU = Math.PI * 2;
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) / 8 * TAU, c = Math.cos(a), s = Math.sin(a);
    // The chase: a slow swell round the ring, and the whole ring breathing a little faster.
    const lift = 0.62 + 0.26 * Math.sin(t * 1.3 - i * TAU / 8) + 0.12 * Math.sin(t * 3.1);
    const r0 = 0.304, r1 = 0.304 - 0.13 * (0.7 + 0.3 * lift), z0 = 0.05, z1 = 0.032, H = 0.17 * lift;
    const at = (u) => { const r = r0 + (r1 - r0) * u; return [c * r, s * r, z0 + (z1 - z0) * u + 4 * H * u * (1 - u)]; };
    const N = lod ? 2 : 8;
    for (let k = 0; k < N; k++) {
      const [x0, y0, za] = at(k / N), [x1, y1, zb] = at((k + 1) / N);
      spike(x0, y0, 0.0055 * (1 - k / N * 0.5), za, x1, y1, zb, JET, o);
    }
    if (lod) continue;
    // Water running down the arc: three blobs, the jet's speed, a little spray off the landing.
    for (let j = 0; j < 3; j++) {
      const u = (t * 0.9 + j / 3 + i * 0.13) % 1, [x, y, z] = at(u), [xn, yn, zn] = at(Math.min(1, u + 0.06));
      spike(x, y, 0.007, z, xn, yn, zn, JET, o);
    }
    const sp = (t * 2.2 + i * 0.37) % 1, [lx, ly] = at(1);
    spike(lx, ly, 0.006, z1, lx + c * 0.02 * sp, ly + s * 0.02 * sp, z1 + 0.035 * Math.sin(sp * Math.PI), JET, o);
  }
  // The bowls overflow all the way round: a curtain off each lip, falling away on a parabola and
  // flaring as it drops, with ripples running down it and streaks of white where it thins. Outward
  // faces only, which is all anybody sees of a sheet of falling water.
  const SEG = lod ? 10 : 28, BANDS = lod ? 2 : 4;
  const curtain = (rl, zl, zb, out, ph) => {
    // One edge of a ribbon at angle `a`: its points down the fall, at u = j / BANDS * reach. Its turn and its swell are the
    // edge's own, and a band's foot is the next one's head, so each is worked out once.
    const edge = (a, reach) => {
      const sw = 1 + 0.12 * Math.sin(t * 2.4 + a * 3 + ph), c = Math.cos(a), s = Math.sin(a), E = [];
      for (let j = 0; j <= BANDS; j++) {
        const u = j / BANDS * reach;
        const r = rl + out * sw * u * (0.55 + 0.45 * u) + 0.0025 * Math.sin(a * 7 + t * 5.3 - u * 9 + ph);
        E.push([c * r, s * r, zl - (zl - zb) * u * u]);
      }
      return E;
    };
    // ⚠ RIBBONS, NOT A SKIRT: a whole ring of opaque faces is a pale dome over the bowl and the
    // stone behind it. Each ribbon is under half its slot and breaks up before it lands, at its own
    // length, so the pedestal shows through the falling water.
    for (let k = 0; k < SEG; k++) {
      const hk = Math.sin(k * 12.9898 + ph * 78.233) * 43758.5453, rk = hk - Math.floor(hk);
      const mid = (k + 0.5) / SEG * TAU, half = TAU / SEG * (0.1 + 0.14 * rk);
      const a0 = mid - half, a1 = mid + half;
      const reach = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * 1.9 + k * 2.3 + ph));
      const E0 = edge(a0, reach), E1 = edge(a1, reach);
      for (let j = 0; j < BANDS; j++) {
        const u0 = j / BANDS * reach, u1 = (j + 1) / BANDS * reach;
        const streak = 0.5 + 0.5 * Math.sin(k * 2.7 + j * 1.3 + t * 3.7 + ph);
        const col = [JET[0] * (0.86 + 0.14 * streak), JET[1] * (0.9 + 0.1 * streak), JET[2]];
        face([E0[j], E1[j], E1[j + 1], E0[j + 1]], col, [0, 0, zl - (zl - zb) * (u0 + u1) / 2], o);
      }
    }
  };
  curtain(0.083, 0.236, 0.157, 0.034, 0);
  curtain(0.149, 0.154, 0.026, 0.05, 1.7);
}

// ── THE GROUND ───────────────────────────────────────────────────────────────
// `P`: { poly(pts, rgb, a, z), disc(r, rgb, a, ox, oy, n, z), glow(x, y, wz, rgbStr, s0, a), A, night, now, waterZ }
export function formalParkPaint(feature, P, fo) {
  const { poly, disc, glow, A, night } = P;
  const dk = (c) => night ? [c[0] * 0.48, c[1] * 0.5, c[2] * 0.54] : c;
  switch (feature) {
    case 'fountain': {
      const FLAG = dk([184, 176, 158]), JOINT = dk([150, 142, 126]);
      const oct = (r) => { const o = []; for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; o.push([Math.cos(a) * r, Math.sin(a) * r]); } return o; };
      poly(oct(0.47), FLAG, A);
      for (let i = 0; i < 8; i++) {
        const a = (i + 0.5) / 8 * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), w = 0.004;
        poly([[c * 0.39 - s * w, s * 0.39 + c * w], [c * 0.47 - s * w, s * 0.47 + c * w], [c * 0.47 + s * w, s * 0.47 - c * w], [c * 0.39 + s * w, s * 0.39 - c * w]], JOINT, A * 0.8);
      }
      // The water, deeper toward the middle, and the white water where the jets come down.
      const wz = P.waterZ;
      poly(oct(0.312), night ? [16, 40, 58] : [70, 128, 150], A, wz);
      poly(oct(0.25), night ? [14, 34, 52] : [56, 112, 140], A * 0.8, wz);
      const t = (P.now || 0) * 0.002;
      for (let i = 0; i < 16; i++) {
        const a0 = i / 16 * Math.PI * 2, a1 = (i + 1) / 16 * Math.PI * 2, r0 = 0.178, r1 = 0.214 + Math.sin(t + i * 1.7) * 0.008;
        poly([[Math.cos(a0) * r0, Math.sin(a0) * r0], [Math.cos(a1) * r0, Math.sin(a1) * r0], [Math.cos(a1) * r1, Math.sin(a1) * r1], [Math.cos(a0) * r1, Math.sin(a0) * r1]],
          night ? [120, 160, 200] : [224, 238, 242], A * 0.55, wz + 0.0003);
      }
      if (night) glow(0, 0, 0.03, '150,200,255', 18, A * 0.4);
      break;
    }
    case 'parterre': {
      poly([[-0.46, -0.46], [0.46, -0.46], [0.46, 0.46], [-0.46, 0.46]], dk([182, 170, 140]), A);   // raked gravel
      const B0 = 0.045, B1 = 0.4, IN = 0.012;
      const COLS = [dk([196, 50, 62]), dk([236, 232, 224]), dk([234, 186, 64]), dk([236, 232, 224])];
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
        poly([[sx * B0, sy * B0], [sx * B1, sy * B0], [sx * B1, sy * B1], [sx * B0, sy * B1]], dk([66, 50, 38]), A, 0.0124);
        // The fan's four wedges of bedding between the hedges, from the bed's inner corner.
        const pt = (t) => { const c = Math.cos(t), s = Math.sin(t), L = (B1 - B0 - IN) / Math.max(c, s); return [sx * (B0 + c * L), sy * (B0 + s * L)]; };
        for (let i = 0; i < 4; i++) {
          const t0 = i * Math.PI / 8 + 0.07, t1 = (i + 1) * Math.PI / 8 - 0.07;
          const mid = (t0 + t1) / 2, cx = sx * (B0 + Math.cos(mid) * 0.05), cy = sy * (B0 + Math.sin(mid) * 0.05);
          const pts = [[cx, cy], pt(t0)];
          if (t0 < Math.PI / 4 && t1 > Math.PI / 4) pts.push([sx * (B1 - IN), sy * (B1 - IN)]);
          pts.push(pt(t1));
          poly(pts, COLS[i], A * 0.92, 0.0128);
        }
      }
      disc(0.075, dk(LIME), A, 0, 0, 16, 0.0124);
      break;
    }
    case 'pergola': {
      const FLAG = dk([192, 184, 166]), JOINT = dk([156, 148, 132]);
      poly([[-0.112, -0.5], [0.112, -0.5], [0.112, 0.5], [-0.112, 0.5]], FLAG, A);
      for (let i = -4; i <= 4; i++) { const y = i * 0.11; poly([[-0.112, y - 0.003], [0.112, y - 0.003], [0.112, y + 0.003], [-0.112, y + 0.003]], JOINT, A * 0.8); }
      // Lavender along both edges of the walk.
      for (const sx of [-1, 1]) {
        poly([[sx * 0.112, -0.47], [sx * 0.168, -0.47], [sx * 0.168, 0.47], [sx * 0.112, 0.47]], dk([70, 54, 40]), A);
        for (let i = 0; i < 12; i++) disc(0.02, dk(i % 3 ? [150, 124, 190] : [128, 104, 172]), A * 0.9, sx * 0.14, -0.43 + i * 0.078, 7, 0.006);
      }
      if (night) glow(0, 0, 0.004, '255,214,150', 12, A * 0.18);
      break;
    }
    case 'forecourt': {
      const S = { ring: dk([104, 100, 106]), ray: dk([166, 160, 150]), sun: dk([168, 118, 62]), gilt: dk([218, 172, 78]) };
      poly([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]], dk([192, 186, 172]), A);
      // A faint square grid of flag joints, under the pattern.
      for (let i = -4; i <= 4; i++) {
        const u = i * 0.125, J = dk([176, 170, 158]);
        poly([[u - 0.002, -0.5], [u + 0.002, -0.5], [u + 0.002, 0.5], [u - 0.002, 0.5]], J, A * 0.7);
        poly([[-0.5, u - 0.002], [0.5, u - 0.002], [0.5, u + 0.002], [-0.5, u + 0.002]], J, A * 0.7);
      }
      const pave = forecourtPaving(fo);
      for (const k of ['ray', 'ring', 'sun', 'gilt']) for (const s of pave) if (s.k === k) poly(s.p, S[k], A);
      if (night) for (const [x, y] of pave.lights) glow(x, y, 0.004, '255,222,160', 16, A * 0.26);
      break;
    }
    case 'statue': {
      poly([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]], dk([186, 180, 166]), A);   // the flags
      disc(0.285, dk([96, 132, 64]), A, 0, 0, 32, 0.004);                                       // the lawn round him
      disc(0.22, dk([196, 50, 62]), A * 0.9, 0, 0, 32, 0.005);                                 // red bedding
      disc(0.15, dk([234, 186, 64]), A * 0.9, 0, 0, 24, 0.006);                                // gold bedding
      disc(0.09, dk(LIME), A, 0, 0, 16, 0.007);
      if (night) glow(0, 0, 0.18, '255,222,160', 14, A * 0.3);
      break;
    }
  }
}
