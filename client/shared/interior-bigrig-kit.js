// WHAT THE FOUR 2076 TRUCKS' CABS SHARE: the room's furniture (docs/proposals/hover-rigs.md, "The truck bar").
//
// Each truck's own file (interior-<name>-2076.js) brings its board: the band of glass, its pages, its keys, the
// HUD and the hologram. This one builds everything round it, from that truck's `look`: the padded dash with a strip
// let into it, the console and the gear lever, the wheel, treadle pedals in an open footwell, the doors, the lockers
// over the screen, the seats and the back wall. The shapes are stated once, so all four cabs are made as well as
// each other; what differs is the material, the wheel, what's in the strip and what's been left lying about.
//
// It stands in for the stock truck's wheel, tunnel, pedals, doors, overhead and seats (interior-fit.js truckFit),
// inside the same walls, floor and roof (truckRoomBody), and it keeps every place something else counts on: the
// wheel's hub and radius, the lever's gate and travel, where the trinkets hang, and the three sight lines.
//
// ⚠ A SURFACE IS A COLOURWAY'S OR IT ISN'T. `surf(tone, mat)` takes the bench's colours, as the stock room does, so
// a retrim still reaches the dash, the doors and the seats. `solid(rgb, …)` is a thing that is that colour whoever
// owns the truck: brass, rubber, walnut.
//
// ⚠ NOTHING HERE IS A CONTROL EXCEPT THE WHEEL, THE LEVER AND THE PEDALS, and those move with the sim. A dial reads
// a sim value. There's no knob or switch that does nothing (docs/reference/cockpit-lettering.md).
//
// Frame as interior-kit.js: shell metres, eye at the origin, +x right, +y forward, +z up. Pure: `live` is an argument.
import { C, clamp, lerp, roundWheel, SHINY, TEXTURE, xfTurn } from './interior-kit.js';
import { bandFrame, lightLine } from './interior-cockpit-kit.js';

const TAU = Math.PI * 2;
const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);

// ── PAINT ────────────────────────────────────────────────────────────────────
export const surf = (tone, mat, k = 0.2) => ({ tone, mat, k });
export function solid(rgb, tex = null, spec = 0, pow = 20, k = 0.2) {
  if (tex) TEXTURE.set(rgb, tex);
  if (spec) SHINY.set(rgb, { spec, pow });
  return { tone: 'dash', rgb, k };
}
const RUBBER = solid([32, 33, 37], 'rubber', 0.12, 10), DARK = solid([11, 12, 14]), STEEL = solid([112, 118, 128], 'brushed', 0.7, 34);
const GLASS_DARK = solid([12, 14, 17], null, 0.6, 60), INK = [226, 228, 224], MIRROR = [118, 138, 160];
SHINY.set(MIRROR, { spec: 0.9, pow: 90 });

// Where faces go: `emit(points, normal, paint)`. One over a raw push, which can carry a material, and one over a
// kit, for a part that is built at rest and turned (K.posed).
export const emitter = (push, fwd = true) => (p, n, c) => push([{ p, n }], c.tone || 'dash', c.k ?? 0.2, fwd, c.rgb, c.emis || 0, c.rgb ? undefined : c.mat);
const kitEmitter = (K) => (p, n, c) => K.face(p, n, c.tone || 'dash', c.k ?? 0.2, c.rgb, c.emis || 0);

// ── SHAPES ───────────────────────────────────────────────────────────────────
function normal(p) {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1]); }
  const l = Math.hypot(x, y, z);
  return l > 1e-10 ? [x / l, y / l, z / l] : null;
}
const middle = (p) => { const c = [0, 0, 0]; for (const v of p) for (let i = 0; i < 3; i++) c[i] += v[i] / p.length; return c; };
// A face turned away from `inside`, a point.
function out(E, p, inside, c) { const n = normal(p); if (!n) return; E(p, dot(n, sub(middle(p), inside)) < 0 ? mul(n, -1) : n, c); }
// A face turned along `dir`.
function facing(E, p, dir, c) { const n = normal(p); if (n) E(p, dot(n, dir) < 0 ? mul(n, -1) : n, c); }
// Rows of points joined into a skin, turned along `dir` (a vector, or a function of the face's middle). `paint` may
// be a function of the column, so one roll can carry two materials.
export function skin(E, rows, dir, paint) {
  for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j + 1 < rows[i].length; j++) {
    const q = [rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]], c = typeof paint === 'function' ? paint(j, i) : paint;
    if (c) facing(E, q, typeof dir === 'function' ? dir(middle(q)) : dir, c);
  }
}
// A block with round edges: centre `c`, its axes, its half sizes, the edges' radius. `puff` domes the face along +N,
// which is what a cushion does. `front` false leaves off the far face, for a pad that lies on something.
export function pad(E, c, [R, U, N], [a, b, d], r, paint, { seg = r < 0.008 ? 1 : 2, puff = 0, back = true } = {}) {
  r = Math.min(r, a * 0.98, b * 0.98, d * 0.98);
  const ring = (ins, z) => { const o = [], w = a - ins, h = b - ins, q = Math.max(1e-4, r - ins); for (const [sx, sy, t0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let i = 0; i <= seg; i++) { const t = (t0 + i / seg) * Math.PI / 2; o.push(add(c, add(add(mul(R, sx * (w - q) + Math.cos(t) * q), mul(U, sy * (h - q) + Math.sin(t) * q)), mul(N, z)))); } return o; };
  const rings = [];
  if (back) for (let i = 0; i <= seg; i++) { const t = i / seg * Math.PI / 2; rings.push(ring(r * (1 - Math.sin(t)), -d + r * (1 - Math.cos(t)))); } else rings.push(ring(0, -d));
  for (let i = seg; i >= 0; i--) { const t = i / seg * Math.PI / 2; rings.push(ring(r * (1 - Math.sin(t)), d - r * (1 - Math.cos(t)))); }
  if (puff) rings.push(ring(r + Math.min(a, b) * 0.35, d + puff * 0.8));
  for (let i = 0; i + 1 < rings.length; i++) { const A = rings[i], B = rings[i + 1]; for (let j = 0; j < A.length; j++) { const k = (j + 1) % A.length; out(E, [A[j], A[k], B[k], B[j]], c, paint); } }
  const top = rings[rings.length - 1];
  if (puff) { const m = add(c, mul(N, d + puff)); for (let j = 0; j < top.length; j++) out(E, [top[j], top[(j + 1) % top.length], m], c, paint); } else facing(E, top, N, paint);
  if (back) facing(E, rings[0], mul(N, -1), paint);
}
const XYZ = [[1, 0, 0], [0, 0, 1], [0, 1, 0]];                     // a pad whose face looks fore or aft
const FLAT = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];                    // one that lies flat
const boxPad = (E, [x0, x1], [y0, y1], [z0, z1], r, paint, o) => pad(E, [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], FLAT, [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2], r, paint, o);
// A turned part: `prof` [[along, radius], …] about `axis` through `c`.
export function turned(E, c, axis, prof, paint, n = 16) {
  const ref = Math.abs(axis[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const u0 = cr(axis, ref), l = Math.hypot(...u0), u = mul(u0, 1 / l), v = cr(axis, u);
  const ring = ([x, r]) => Array.from({ length: n }, (_, i) => { const t = i / n * TAU; return add(add(c, mul(axis, x)), add(mul(u, Math.cos(t) * r), mul(v, Math.sin(t) * r))); });
  for (let i = 0; i + 1 < prof.length; i++) {
    const [x0, r0] = prof[i], [x1, r1] = prof[i + 1], A = ring(prof[i]), B = ring(prof[i + 1]), P = typeof paint === 'function' ? paint(i) : paint;
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n, t = (j + 0.5) / n * TAU, rad = add(mul(u, Math.cos(t)), mul(v, Math.sin(t)));
      // out of the metal: along the radius by the length, along the axis by how it steps in
      const d = add(mul(rad, x1 - x0), mul(axis, r0 - r1));
      const q = r1 < 1e-4 ? [A[j], A[k], B[j]] : r0 < 1e-4 ? [A[j], B[k], B[j]] : [A[j], A[k], B[k], B[j]];
      if (Math.hypot(...d) > 1e-7) facing(E, q, d, P);
    }
  }
}
// Stitches along a line lying on a surface whose normal is `n`.
export function stitches(E, pts, n, rgb, { step = 0.013, w = 0.0011, len = 0.62 } = {}) {
  const c = { tone: 'dash', rgb, k: 0.3 };
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], d = sub(pts[i + 1], a), L = Math.hypot(...d); if (L < 1e-4) continue;
    const nn = typeof n === 'function' ? n(i) : n, s0 = [nn[1] * d[2] - nn[2] * d[1], nn[2] * d[0] - nn[0] * d[2], nn[0] * d[1] - nn[1] * d[0]], s = mul(s0, w / (Math.hypot(...s0) || 1)), m = Math.max(1, Math.round(L / step));
    for (let j = 0; j < m; j++) { const p = add(a, mul(d, (j + 0.2) / m)), q = add(a, mul(d, (j + 0.2 + len) / m)); facing(E, [sub(p, s), sub(q, s), add(q, s), add(p, s)], nn, c); }
  }
}

// ── THE DASH ─────────────────────────────────────────────────────────────────
// One section drawn door to door in the screen's own shallow curve: a padded roll under the glass, the strip let in
// below it, a second roll at the knee, and then nothing, because the footwell is open. Section points are
// [y, z] on the centreline; `sagAt` brings the ends back.
const SAG = 0.045;
export const sagAt = (P, x) => { const q = (x - P.xCentre) / P.halfW; return -SAG * q * q; };
const ROLL = [[0.668, -0.424], [0.612, -0.417], [0.576, -0.421], [0.553, -0.434], [0.545, -0.453], [0.551, -0.472], [0.566, -0.484], [0.580, -0.486]];
const STRIP_Y = 0.578, STRIP = [-0.486, -0.590];
const KNEE = [[0.580, -0.590], [0.562, -0.593], [0.541, -0.604], [0.532, -0.624], [0.534, -0.648], [0.549, -0.668], [0.576, -0.680], [0.620, -0.684]];
const stripAt = (P, x, z, up = 0) => [x, STRIP_Y + sagAt(P, x) - up, z];
const screenAt = (P, x) => { const u = (x - P.xCentre) / P.halfW; return P.front - (P.screenWrap ?? 0) * u * u; };
const wellY = (P, x) => Math.min(0.93, screenAt(P, x) - 0.03);

export function rigDash(S) {
  const { E, P, look: L } = S, xL = P.xCentre - P.halfW, xR = P.xCentre + P.halfW, xs = range(xL, xR, 26), aft = [0, -1, 0.35];
  const row = (prof) => xs.map((x) => prof.map(([y, z]) => [x, y + sagAt(P, x), z]));
  const away = (y0, z0) => (m) => [0, m[1] - y0 - sagAt(P, m[0]), m[2] - z0];
  skin(E, row(ROLL), away(0.60, -0.462), L.roll);
  skin(E, row([[0.580, STRIP[0]], [STRIP_Y, STRIP[0] - 0.004], [STRIP_Y, STRIP[1] + 0.004], [0.580, STRIP[1]]]), aft, L.strip);
  skin(E, row(KNEE), away(0.60, -0.636), L.knee);
  // a metal bead along each edge of the strip
  for (const z of [STRIP[0] - 0.003, STRIP[1] + 0.003]) S.K.tube(xs.map((x) => stripAt(P, x, z, 0.001)), 0.0028, 'dash', 0.3, L.metal.rgb, 0, { sides: 6 });
  if (L.stitch) {
    stitches(E, xs.map((x) => [x, 0.5455 + sagAt(P, x) - 0.0009, -0.460]), [0, -1, 0.05], L.stitch);
    stitches(E, xs.map((x) => [x, 0.5333 + sagAt(P, x) - 0.0009, -0.640]), [0, -1, -0.05], L.stitch);
  }
  // the top, back to the glass, under the board's own wing
  skin(E, xs.map((x) => { const f = screenAt(P, x); return [[x, 0.660 + sagAt(P, x), -0.424], [x, (0.66 + f) / 2, -0.432], [x, f - 0.02, -0.462], [x, f, -0.482]]; }), [0, 0, 1], L.top);
  // the footwell: its roof, the toe board, and the glass's foot carried down behind it
  skin(E, xs.map((x) => { const f = wellY(P, x); return [[x, 0.620 + sagAt(P, x), -0.684], [x, f, -0.700]]; }), [0, 0, -1], DARK);
  skin(E, xs.map((x) => { const f = wellY(P, x); return [[x, f, -0.700], [x, f, -0.980], [x, f - 0.10, P.floor + 0.002]]; }), [0, -1, 0.2], L.carpet);
  for (const [x, s] of [[xL + 0.001, 1], [xR - 0.001, -1]]) {
    const o = sagAt(P, x), f = screenAt(P, x);
    facing(E, [[x, 0.55 + o, -0.45], [x, f, -0.482], [x, f, -0.70], [x, 0.55 + o, -0.66]], [s, 0, 0], L.knee);
  }
  // the light line under the knee, which is what you find the pedals by at night
  lightLine(S.K, range(xL + 0.03, xR - 0.03, 14).map((x) => [x, 0.612 + sagAt(P, x), -0.6865]), 0.0024, S.glow, S.on ? 0.55 : 0.05);
}

// What's let into the strip: vents, the glove box and its catch, and a maker's plate.
export function rigStrip(S) {
  const { E, K, P, look: L } = S, aft = [0, -1, 0];
  for (const v of L.vents || []) {
    const c = stripAt(P, v.x, -0.538);
    if (v.w) {                                                        // a slot of blades
      pad(E, add(c, [0, -0.003, 0]), [[1, 0, 0], [0, 0, 1], aft], [v.w / 2, 0.034, 0.006], 0.005, L.metal, { back: false });
      facing(E, [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => add(c, [a * (v.w / 2 - 0.006), -0.0096, b * 0.028])), aft, DARK);
      for (const z of range(-0.021, 0.021, 4)) pad(E, add(c, [0, -0.011, z]), [[1, 0, 0], [0, -0.35, 0.94], [0, -0.94, -0.35]], [v.w / 2 - 0.007, 0.0045, 0.0012], 0.001, L.blade || RUBBER, { seg: 1 });
      pad(E, add(c, [0, -0.0145, 0]), [[1, 0, 0], [0, 0, 1], aft], [0.004, 0.024, 0.0022], 0.002, L.metal, { seg: 1, back: false });
    } else {                                                          // a round one, on a ball
      turned(E, c, aft, [[-0.002, 0.041], [0.006, 0.041], [0.010, 0.037], [0.008, 0.033], [-0.004, 0.031]], L.metal, 20);
      turned(E, c, aft, [[-0.003, 0.031], [0.003, 0.028]], DARK, 16);
      facing(E, range(0, 15, 15).map((i) => add(c, [Math.cos(i / 16 * TAU) * 0.028, -0.003, Math.sin(i / 16 * TAU) * 0.028])), aft, DARK);
      for (const z of [-0.016, -0.0055, 0.0055, 0.016]) { const w = Math.sqrt(0.0295 ** 2 - z * z); pad(E, add(c, [0, -0.0062, z]), [[1, 0, 0], [0, -0.4, 0.92], [0, -0.92, -0.4]], [w, 0.0032, 0.001], 0.0008, L.blade || RUBBER, { seg: 1 }); }
      turned(E, add(c, [0, -0.006, 0]), aft, [[0, 0.0075], [0.003, 0.0070], [0.0045, 0.0045], [0.005, 0]], L.metal, 12);
    }
  }
  if (L.glove) {
    const [x0, x1] = L.glove, zs = [STRIP[0] - 0.012, STRIP[1] + 0.012], n = 8, ln = (z) => range(x0, x1, n).map((x) => stripAt(P, x, z, 0.0012));
    K.tube([...ln(zs[0]), ...ln(zs[1]).reverse()], 0.0016, 'dash', 0, DARK.rgb, 0, { sides: 4, closed: true });
    const m = (x0 + x1) / 2, c = stripAt(P, m, STRIP[0] - 0.026);
    pad(E, add(c, [0, -0.004, 0]), XYZ_AFT, [0.024, 0.0075, 0.005], 0.0035, L.metal, { back: false });
    pad(E, add(c, [0, -0.0092, -0.001]), XYZ_AFT, [0.015, 0.0030, 0.0012], 0.001, DARK, { seg: 1, back: false });
  }
  if (L.plate) {
    const c = stripAt(P, L.plate.x, -0.538, 0.001), w = L.plate.w || 0.11, Pn = K.panel(add(c, [0, -0.003, 0]), [1, 0, 0], [0, 0, 1]);
    pad(E, c, XYZ_AFT, [w, 0.021, 0.003], 0.0025, L.metal, { seg: 1, back: false });
    Pn.fitText(L.plate.text, 0, 0, w * 1.8, L.plate.h || 0.0165, L.plate.ink || DARK.rgb, 0, 0.0016);
    for (const s of [-1, 1]) turned(E, add(c, [s * (w - 0.008), -0.003, 0]), aft, [[0, 0.0028], [0.0014, 0.0022], [0.0018, 0]], STEEL, 8);
  }
}
const XYZ_AFT = [[1, 0, 0], [0, 0, 1], [0, -1, 0]];

// The round dials in the strip, each on a sim value: `read(live)` is 0 to 1 round the dial, or an hour for a clock.
// ⚠ WHAT MOVES IS A PART OF ITS OWN. A part is rebuilt whole when anything it reads changes, so a case never shares one
// with its needle, nor the radio with its level lamps.
const dialAt = (P, d) => stripAt(P, d.x, -0.538, 0.004);
export function rigDialCases(S) {
  const { E, P, look: L } = S;
  for (const d of L.dials || []) { const r = d.r || 0.036; turned(E, dialAt(P, d), [0, -1, 0], [[-0.006, r * 1.20], [0.004, r * 1.20], [0.009, r * 1.12], [0.007, r * 1.0]], L.metal, 22); }
}
export function rigDials(S) {
  const { K, P, look: L } = S;
  for (const d of L.dials || []) {
    const r = d.r || 0.036, c = dialAt(P, d);
    const Pn = K.panel(add(c, [0, -0.002, 0]), [1, 0, 0], [0, 0, 1]), ink = L.ink || INK, face = L.face || GLASS_DARK.rgb, lit = S.on ? 0.35 : 0.02;
    Pn.disc(0, 0, r, face, 0, 0.0005, 22);
    if (d.clock) {
      const h = num(S.L.hour, 10.2) % 12;
      for (let i = 0; i < 12; i++) Pn.spoke(0, 0, i / 12 * TAU, r * (i % 3 ? 0.84 : 0.74), r * 0.94, i % 3 ? 0.0006 : 0.0011, ink, lit, 0.001);
      Pn.spoke(0, 0, Math.PI / 2 - h / 12 * TAU, -r * 0.12, r * 0.52, 0.0014, ink, 0.4, 0.002, 0.0008);
      Pn.spoke(0, 0, Math.PI / 2 - (h % 1) * TAU, -r * 0.14, r * 0.80, 0.0010, ink, 0.4, 0.0028, 0.0005);
      Pn.disc(0, 0, r * 0.08, L.metal.rgb, 0, 0.0034, 10);
      continue;
    }
    const v = clamp(num(d.read(S.L)), 0, 1), a = (t) => Math.PI * (1.22 - 1.44 * t);
    for (let i = 0; i <= 10; i++) Pn.spoke(0, 0, a(i / 10), r * (i % 5 ? 0.80 : 0.70), r * 0.93, i % 5 ? 0.0006 : 0.0012, ink, lit, 0.001);
    const [w0, w1] = d.warn;
    Pn.annulus(0, 0, r * 0.86, r * 0.94, C.red, 0.4, 0.0012, 6, a(w1), a(w0));
    Pn.text(d.name, 0, -r * 0.52, 0.0082, ink, lit, 0.0012);
    const bad = v >= w0 && v <= w1;
    Pn.spoke(0, 0, a(v), -r * 0.20, r * 0.82, 0.0016, bad ? C.red : L.needle || C.amber, S.on ? 0.85 : 0.1, 0.0024, 0.0005);
    Pn.disc(0, 0, r * 0.13, DARK.rgb, 0, 0.0032, 12);
  }
}

// ── THE BAND'S FRAME ── A bead round each page, end caps, and a padded hood over the driver's page.
export function rigBand(S) {
  const { E, K, P, look: L } = S, B = P.refit.band, D = B.dash, curve = B.curve(P), F = bandFrame(curve, D.lean), sOf = (x) => (x - D.xL) / (D.xR - D.xL);
  const at = (x, v, lift = 0.012) => { const Pn = F.at(K, sOf(x), v, lift); return Pn.pt(0, 0, 0); };
  for (const sc of B.pages) {
    const w = sc.w + 0.005, h0 = B.v - B.h - 0.005, h1 = B.v + B.h + 0.005, c = 0.008, n = 6, pts = [];
    for (const x of range(sc.x - w + c, sc.x + w - c, n)) pts.push(at(x, h1));
    for (const [x, v] of [[sc.x + w, h1 - c], [sc.x + w, h0 + c]]) pts.push(at(x, v));
    for (const x of range(sc.x + w - c, sc.x - w + c, n)) pts.push(at(x, h0));
    for (const [x, v] of [[sc.x - w, h0 + c], [sc.x - w, h1 - c]]) pts.push(at(x, v));
    K.tube(pts, 0.0021, 'dash', 0.3, L.bezel.rgb, 0, { sides: 5, closed: true });
  }
  // the band's own top and bottom rails, and a cap at each door
  const xs = range(D.xL + 0.01, D.xR - 0.01, 26);
  K.tube(xs.map((x) => at(x, D.h + 0.002, 0.004)), 0.0040, 'dash', 0.3, L.metal.rgb, 0, { sides: 6 });
  K.tube(xs.map((x) => at(x, 0.0015, 0.007)), 0.0032, 'dash', 0.3, L.metal.rgb, 0, { sides: 6 });
  for (const x of [D.xL + 0.004, D.xR - 0.004]) K.tube([at(x, 0, 0.006), at(x, D.h * 0.5, 0.008), at(x, D.h + 0.002, 0.004)], 0.0075, 'dash', 0.2, L.metal.rgb, 0, { sides: 6 });
  // ⚠ THE HOOD STANDS ABOVE THE GLASS, NEVER IN FRONT OF IT: its lip is on the line from the eye over the band's top.
  if (!B.hood) return;
  const { x: hx, w: hw } = B.hood, rise = B.hood.rise || 0.022, N = 16;
  skin(E, range(-1, 1, N).map((t) => {
    const x = hx + t * hw, k = Math.sqrt(Math.max(0, 1 - Math.abs(t) ** 5)), top = at(x, D.h + 0.002, 0.002), g = (dy, dz) => [x, top[1] + dy, top[2] + dz];
    return [g(-0.004, -0.001), g(-0.020 * k, 0.004 + rise * 0.55 * k), g(-0.026 * k, 0.006 + rise * 0.86 * k), g(-0.018 * k, 0.007 + rise * k), g(0.030, 0.006 + rise * k), g(0.085, 0.004 + rise * 0.6 * k), g(0.13, -0.004)];
  }), (m) => [0, m[1] < at(m[0], D.h)[1] - 0.012 ? -1 : 0.05, 1], L.hood || L.roll);
}

// ── THE CONSOLE AND THE LEVER ────────────────────────────────────────────────
const CX = [0.27, 0.85], CZ = -0.73;                                 // the console's sides and its top
export function rigConsole(S) {
  const { E, K, P, look: L } = S, z0 = P.floor, [x0, x1] = CX, m = (x0 + x1) / 2, up = [0, 0, 1];
  // the body: sides that lean in, a rolled edge, and a top that climbs to the dash at the front
  const top = (y) => CZ + (y > 0.36 ? (y - 0.36) * (y - 0.36) * 4.2 : 0);
  const ys = [-0.42, -0.41, -0.30, -0.10, 0.10, 0.30, 0.38, 0.45, 0.51, 0.555];
  const sect = (y) => { const t = top(y), e = 0.030; return [[x0 - 0.012, y, z0], [x0, y, t - 0.10], [x0 + 0.002, y, t - e], [x0 + 0.010, y, t - 0.010], [x0 + e, y, t], [m, y, t + 0.002], [x1 - e, y, t], [x1 - 0.010, y, t - 0.010], [x1 - 0.002, y, t - e], [x1, y, t - 0.10], [x1 + 0.012, y, z0]]; };
  skin(E, ys.map(sect), (q) => [q[0] - m, 0, (q[2] - (CZ - 0.09)) * 1.6], (j) => (j < 1 || j > 8 ? L.side : L.console));
  facing(E, sect(-0.42), [0, -1, 0], L.side);
  // the inlay down its middle, a bead round it, and light along the foot
  const inlay = [[x0 + 0.045, -0.03], [x1 - 0.045, -0.03], [x1 - 0.045, 0.375], [x0 + 0.045, 0.375]];
  facing(E, inlay.map(([x, y]) => [x, y, CZ + 0.0035]), up, L.strip);
  K.tube(inlay.map(([x, y]) => [x, y, CZ + 0.0035]), 0.0024, 'dash', 0.3, L.metal.rgb, 0, { sides: 5, closed: true });
  for (const x of [x0 - 0.010, x1 + 0.010]) lightLine(K, [[x, -0.40, z0 + 0.10], [x, 0.56, z0 + 0.10]], 0.0024, S.glow, S.on ? 0.4 : 0.05);
  // the arm rest over the back of it, with its catch
  boxPad(E, [x0 + 0.03, x1 - 0.03], [-0.44, -0.06], [CZ + 0.002, CZ + 0.085], 0.030, L.seatA, { puff: 0.008 });
  if (L.stitch) for (const x of [x0 + 0.085, x1 - 0.085]) stitches(E, [[x, -0.41, CZ + 0.0890], [x, -0.10, CZ + 0.0890]], up, L.stitch);
  pad(E, [m, -0.058, CZ + 0.045], XYZ_AFT.map((v, i) => (i === 2 ? [0, 1, 0] : v)), [0.026, 0.008, 0.005], 0.004, L.metal, { back: false });
  // two cup holders in the inlay, the wells dark
  for (const y of L.cups || [0.035, 0.135]) { turned(E, [0.735, y, CZ + 0.004], up, [[0, 0.047], [0.005, 0.046], [0.006, 0.041], [-0.002, 0.039]], L.metal, 20); facing(E, range(0, 15, 15).map((i) => [0.735 + Math.cos(i / 16 * TAU) * 0.039, y + Math.sin(i / 16 * TAU) * 0.039, CZ + 0.0042]), up, DARK); }
  if (L.freight) L.freight(S, E, CZ);
}
export function rigLever(S) {
  const { E, K, look: L } = S, tz = CZ + 0.004, base = [0.40, 0.25, tz], gear = String(S.gear).trim(), g = parseInt(gear, 10);
  let gx = 0, gy = 0;
  if (Number.isFinite(g) && g > 0) { gx = ((((g - 1) >> 1) % 4) - 1.5) * 0.035; gy = g % 2 ? 0.05 : -0.05; } else if (gear === 'R') { gx = -0.09; gy = 0.05; }
  // the gate: a plate with its slots cut in it, lit from under
  pad(E, base, FLAT, [0.088, 0.092, 0.006], 0.005, L.gate || L.metal, { back: false });
  const Pn = K.panel(add(base, [0, 0, 0.0062]), [1, 0, 0], [0, 1, 0]);
  for (let i = 0; i < 4; i++) Pn.rect(-0.0555 + i * 0.035, -0.056, -0.0495 + i * 0.035, 0.056, i % 2 ? DARK.rgb : DARK.rgb, 0, 0.0004);
  Pn.rect(-0.0555, -0.003, 0.0555, 0.003, DARK.rgb, 0, 0.0005);
  for (let i = 0; i < 4; i++) Pn.rect(-0.0535 + i * 0.035, -0.054, -0.0515 + i * 0.035, 0.054, S.glow, S.on ? 0.55 : 0.05, 0.0007);
  // the gaiter in folds, leaning with the lever
  const lean = (t) => [base[0] + gx * t, base[1] + (gy - 0.04) * t, tz + 0.006 + t * 0.30], fold = [[0, 0.060], [0.020, 0.0605], [0.045, 0.052], [0.070, 0.0535], [0.098, 0.044], [0.125, 0.0455], [0.155, 0.036], [0.185, 0.0375], [0.215, 0.027], [0.245, 0.0275], [0.275, 0.0165], [0.300, 0.0125]];
  const ring = ([t, r]) => { const c = lean(t), sq = 0.42 * (1 - t / 0.3); return range(0, 20, 20).map((i) => { const a = i / 20 * TAU, k = 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) ** sq; return [c[0] + Math.cos(a) * r * k, c[1] + Math.sin(a) * r * k, c[2]]; }); };
  skin(E, fold.map(ring), (q) => { const c = lean((q[2] - tz - 0.006) / 0.30); return [q[0] - c[0], q[1] - c[1], 0.012]; }, L.gaiter || L.seatB);
  const top = lean(1.24), foot = lean(0.26);
  K.rod(foot, top, 0.0085, 'dash', 0.3, L.metal.rgb, 0, 12);
  turned(E, add(top, [0, 0, -0.018]), [0, 0, 1], [[0, 0.0100], [0.003, 0.0170], [0.008, 0.0170], [0.010, 0.0130]], L.metal, 16);
  turned(E, add(top, [0, 0, -0.008]), [0, 0, 1], [[0, 0.0130], [0.006, 0.0240], [0.018, 0.0315], [0.031, 0.0320], [0.042, 0.0270], [0.047, 0.0215]], L.knob, 18);
  turned(E, add(top, [0, 0, 0.0388]), [0, 0, 1], [[0, 0.0215], [0.0016, 0.0205]], L.metal, 18);
  // the pattern, let into its crown
  const Cr = K.panel(add(top, [0, 0, 0.0406]), [1, 0, 0], [0, 1, 0]);
  Cr.disc(0, 0, 0.0200, L.knobTop || DARK.rgb, 0, 0, 18);
  for (const x of [-0.0105, -0.0035, 0.0035, 0.0105]) Cr.rect(x - 0.0008, -0.0110, x + 0.0008, 0.0110, INK, S.on ? 0.5 : 0.1, 0.0006);
  Cr.rect(-0.0113, -0.0008, 0.0113, 0.0008, INK, S.on ? 0.5 : 0.1, 0.0006);
}

// ── THE WHEEL ────────────────────────────────────────────────────────────────
// ⚠ ITS HUB, RAKE, RADIUS AND LOCK ARE THE STOCK TRUCK'S: cab-view's grab and the trinket gate find it there. A
// bought wheel (`toys.wheel`) is still roundWheel's, because its colours and its boss are the thing that was bought.
export const HUB = [0, 0.37, -0.50], RAKE = 0.95, WHEEL_R = 0.22, LOCK = 270;
const WU = [0, Math.sin(RAKE), Math.cos(RAKE)], WN = [0, -Math.cos(RAKE), Math.sin(RAKE)];
function wheelRest(K, L) {
  const E = kitEmitter(K), w = L.wheel, R = WHEEL_R, W = (x, y, z = 0) => add(add(add(HUB, [x, 0, 0]), mul(WU, y)), mul(WN, z)), AX = [[1, 0, 0], WU, WN];
  const N = 48, pts = range(0, N - 1, N - 1).map((i) => { const t = i / N * TAU; return W(Math.cos(t) * R, Math.sin(t) * R); });
  // `grips` [[from, to], …] in degrees are the second material's arcs; the rim is a shade fatter there
  const inGrip = (d) => (w.grips || []).some(([a, b]) => ((d - a) % 360 + 360) % 360 < ((b - a) % 360 + 360) % 360);
  K.tube(pts, (i) => (w.tube || 0.0165) * (inGrip(i / N * 360) ? 1.10 : 1), 'dash', 0.15, (i) => (inGrip((i + 0.5) / N * 360) ? w.rimB || w.rim : w.rim).rgb, 0, { sides: 12, closed: true, up: WN });
  if (L.stitch && w.sewn !== false) for (const [a, b] of w.grips || [[0, 360]]) { const m = Math.round((((b - a) % 360 + 360) % 360 || 360) / 8); stitches(E, range(0, m, m).map((i) => { const t = (a + ((((b - a) % 360 + 360) % 360) || 360) * i / m) * Math.PI / 180, r = R - (w.tube || 0.0165) * 1.09; return W(Math.cos(t) * r, Math.sin(t) * r, 0.0075); }), (i) => { void i; return WN; }, L.stitch, { step: 0.010, w: 0.0010 }); }
  // where a grip meets the rim, a metal band
  if (w.bands !== false) for (const g of w.grips || []) for (const d of g) { const t0 = (d - 1.3) * Math.PI / 180, t1 = (d + 1.3) * Math.PI / 180; K.rod(W(Math.cos(t0) * R, Math.sin(t0) * R), W(Math.cos(t1) * R, Math.sin(t1) * R), (w.tube || 0.0165) * 1.16, 'dash', 0.3, L.metal.rgb, 0, 12); }
  // the spokes: each a blade that widens into the hub and dishes back to it
  for (const d of w.spokes) {
    const t = d * Math.PI / 180, u = [Math.cos(t), Math.sin(t)], s = [-u[1], u[0]], st = [[0.050, 0.030, 0.018], [0.085, 0.021, 0.013], [0.130, 0.017, 0.006], [0.175, 0.016, 0.001], [0.206, 0.018, 0]];
    const q = (r, k, z) => W(u[0] * r + s[0] * k, u[1] * r + s[1] * k, z), k0 = w.spokeW || 1;
    skin(E, st.map(([r, h, z]) => [q(r, -h * k0, z - 0.004), q(r, -h * k0 * 0.82, z + 0.004), q(r, h * k0 * 0.82, z + 0.004), q(r, h * k0, z - 0.004)]), WN, w.spoke);
    skin(E, st.map(([r, h, z]) => [q(r, -h * k0, z - 0.004), q(r, h * k0, z - 0.004)]), mul(WN, -1), w.spoke);
    if (w.slot !== false) E([q(0.088, -0.0055 * k0, 0.0172), q(0.180, -0.0040 * k0, 0.0050), q(0.180, 0.0040 * k0, 0.0050), q(0.088, 0.0055 * k0, 0.0172)], WN, w.slot || DARK);
  }
  // the hub, the pad on it and what's written there
  if (w.hub === 'square') {
    pad(E, W(0, 0, 0.008), AX, [0.070, 0.056, 0.018], 0.014, w.boss); pad(E, W(0, 0, 0.0285), AX, [0.058, 0.044, 0.006], 0.005, w.pad || RUBBER, { back: false });
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) turned(E, W(x * 0.062, y * 0.048, 0.026), WN, [[0, 0.0042], [0.0022, 0.0036], [0.0028, 0]], L.metal, 8);
  } else {
    turned(E, HUB, WN, [[-0.016, 0.050], [0.010, 0.066], [0.020, 0.064], [0.025, 0.056]], w.boss, 26);
    turned(E, HUB, WN, [[0.0235, 0.057], [0.0275, 0.055], [0.0285, 0.050], [0.0265, 0.047]], L.metal, 26);
    turned(E, HUB, WN, [[0.0262, 0.0475], [0.0310, 0.030], [0.0325, 0.0001]], w.pad || RUBBER, 24);
  }
}
export function rigWheel(S) {
  const { K, look: L } = S, style = S.toys.wheel || null, w = L.wheel, steer = num(S.L.steer), z = w.hub === 'square' ? 0.0350 : 0.0330;
  if (style) roundWheel(K, HUB, RAKE, WHEEL_R, steer, LOCK, w.rim.rgb, w.spokes, w.boss.rgb, style);
  else {
    const X = xfTurn(HUB, WN, steer * LOCK * Math.PI / 180);
    K.posed('rigWheel:' + S.P.label, X, () => wheelRest(K, L));
    K.posed('rigWheelBadge:' + S.P.label, X, (word, h, ink, lit) => {
      const Pn = K.panel(add(HUB, mul(WN, z)), [1, 0, 0], WU);
      Pn.text(word, 0, w.badgeUp || 0, h, ink, lit, 0.0008);
    }, w.word, w.wordH || 0.0118, w.ink || L.metal.rgb, w.glow ? 0.7 : 0.12);
  }
  if (w.glow && !style) K.panel(add(HUB, mul(WN, 0.0345)), [1, 0, 0], WU).annulus(0, 0, 0.0400, 0.0425, S.glow, S.on ? 0.85 : 0.08, 0.0006, 28);
}
// The column it stands on: a shroud in two halves, and the two stalks in the stock places.
export function rigColumn(S) {
  const { E, K, look: L } = S, ax = [0, 0.812, -0.584], ay = [0, 0.584, 0.812];
  pad(E, [0, 0.475, -0.590], [[1, 0, 0], ay, ax], [0.062, 0.050, 0.095], 0.024, L.shroud || RUBBER, { seg: 3 });
  K.tube([[-0.0625, 0.430, -0.532], [-0.0625, 0.552, -0.620]], 0.0014, 'dash', 0, DARK.rgb, 0, { sides: 4 });
  for (const [s, tip] of [[-1, STEEL], [1, L.jakeTip || solid([176, 118, 44], 'rubber')]]) {
    const a = [s * 0.055, 0.470, -0.555], b = [s * 0.205, 0.438, s < 0 ? -0.530 : -0.572], c = [s * 0.252, 0.426, s < 0 ? -0.523 : -0.578];
    K.tube([a, mul(add(a, b), 0.5), b], [0.0095, 0.0075, 0.0070], 'dash', 0.1, RUBBER.rgb, 0, { sides: 8 });
    K.tube([b, add(b, mul(sub(c, b), 0.25)), add(b, mul(sub(c, b), 0.80)), c], [0.0072, 0.0118, 0.0130, 0.0095], 'dash', 0.15, RUBBER.rgb, 0, { sides: 10, flat: 0.7 });
    K.rod(add(b, mul(sub(c, b), 0.34)), add(b, mul(sub(c, b), 0.46)), 0.0133, 'dash', 0.2, tip.rgb, 0, 10);
  }
}

// ── THE PEDALS ── Treadles hinged at the floor, as a big truck's are, so they show under the dash. The toe end goes
// down as a foot goes on.
const TREADLES = [['clutch', -0.215, 0.044, 0.155, 0], ['brake', -0.045, 0.060, 0.170, 0], ['throttle', 0.135, 0.042, 0.220, -0.03]];
// One at rest: a pad on its hinge, ribbed, with the rod that pushes on through the board. `metal` colours it.
function treadle(K, [, x, w, len, sh], floor, metal) {
  const E = kitEmitter(K), z = floor + 0.012, a = 1.02, u = [0, Math.cos(a), Math.sin(a)], n = [0, -Math.sin(a), Math.cos(a)], y0 = 0.535 + sh, c = add([x, y0, z + 0.016], mul(u, len / 2));
  pad(E, c, [[1, 0, 0], u, n], [w, len / 2, 0.006], 0.005, metal);
  pad(E, add(c, mul(n, 0.0075)), [[1, 0, 0], u, n], [w - 0.008, len / 2 - 0.010, 0.003], 0.003, RUBBER, { seg: 1, back: false });
  for (const t of range(-0.36, 0.36, 5)) pad(E, add(add(c, mul(u, len * t)), mul(n, 0.0118)), [[1, 0, 0], u, n], [w - 0.014, 0.0040, 0.0020], 0.0014, RUBBER, { seg: 1, back: false });
  K.rod([x - w * 0.8, y0, z + 0.010], [x + w * 0.8, y0, z + 0.010], 0.0085, 'dash', 0.1, STEEL.rgb, 0, 8);
  K.rod(add(add([x, y0, z + 0.016], mul(u, len * 0.72)), mul(n, -0.006)), [x, 0.82, floor + 0.12], 0.0065, 'dash', 0.1, STEEL.rgb, 0, 6);
}
// Posed, like the wheel, so a foot moves them without building them again.
export function rigPedals(S) {
  const { K, P, look: L } = S, pd = S.L.pedals || {};
  for (const t of TREADLES) K.posed('rigPedal:' + t[0] + P.label, xfTurn([t[1], 0.535 + t[4], P.floor + 0.022], [1, 0, 0], -0.42 * clamp(num(pd[t[0]]), 0, 1)), () => treadle(K, t, P.floor, L.metal));
}
export function rigFloor(S) {
  const { E, P, look: L } = S;
  boxPad(E, [-0.46, 0.25], [-0.34, 0.70], [P.floor + 0.001, P.floor + 0.011], 0.004, L.mat || RUBBER, { seg: 1, back: false });
  boxPad(E, [0.93, 1.58], [-0.30, 0.76], [P.floor + 0.001, P.floor + 0.011], 0.004, L.mat || RUBBER, { seg: 1, back: false });
  for (const y of range(0.10, 0.44, 5)) boxPad(E, [-0.17, 0.21], [y, y + 0.022], [P.floor + 0.0105, P.floor + 0.0150], 0.002, RUBBER, { seg: 1, back: false });
  // a foot rest beside the clutch
  pad(E, [-0.375, 0.64, P.floor + 0.085], [[1, 0, 0], [0, 0.6, 0.8], [0, -0.8, 0.6]], [0.055, 0.095, 0.007], 0.006, L.metal);
  for (const t of range(-0.065, 0.065, 4)) pad(E, add([-0.375, 0.64, P.floor + 0.085], add(mul([0, 0.6, 0.8], t), mul([0, -0.8, 0.6], 0.008))), [[1, 0, 0], [0, 0.6, 0.8], [0, -0.8, 0.6]], [0.044, 0.006, 0.0022], 0.0016, RUBBER, { seg: 1, back: false });
}

// ── THE DOORS ────────────────────────────────────────────────────────────────
export function rigDoors(S) {
  const { E, K, P, look: L } = S;
  for (const s of [-1, 1]) {
    const x = P.xCentre + s * P.halfW, q = (dx, y, z) => [x - s * dx, y, z], inn = [-s, 0, 0];
    const along = (prof, y0, y1, n, paint, k = () => 1) => skin(E, range(y0, y1, n).map((y) => prof.map(([dx, z]) => q(dx * k(y), y, z))), (m) => [-s * 0.6, 0, m[2] - prof.reduce((a, p) => a + p[1], 0) / prof.length > 0 ? 0.6 : -0.4], paint);
    // the capping along the window's sill, with a bead under it
    along([[0, -0.262], [0.020, -0.260], [0.040, -0.268], [0.049, -0.286], [0.044, -0.306], [0.026, -0.318], [0, -0.320]], -0.74, 0.585, 12, L.roll);
    if (L.stitch) stitches(E, [q(0.0498, -0.72, -0.288), q(0.0498, 0.57, -0.288)], inn, L.stitch);
    // the panel under it: the strip's own material, in a bead
    facing(E, [q(0.004, -0.40, -0.352), q(0.004, 0.50, -0.352), q(0.004, 0.50, -0.432), q(0.004, -0.40, -0.432)], inn, L.strip);
    K.tube([q(0.004, -0.40, -0.352), q(0.004, 0.50, -0.352), q(0.004, 0.50, -0.432), q(0.004, -0.40, -0.432)], 0.0026, 'dash', 0.3, L.metal.rgb, 0, { sides: 5, closed: true });
    // the pleats under that, between it and the arm rest
    skin(E, range(-0.40, 0.42, 28).map((y, i) => [q(0.004 + (i % 2) * 0.008, y, -0.446), q(0.006 + (i % 2) * 0.012, y, -0.475), q(0.004 + (i % 2) * 0.008, y, -0.512)]), inn, L.seatB);
    // the arm rest, swelling to where the elbow goes, and the pull at the front of it
    const swell = (y) => 0.55 + 0.45 * Math.sin(Math.PI * clamp((y + 0.52) / 0.98, 0, 1)) ** 0.5;
    along([[0, -0.512], [0.070, -0.512], [0.094, -0.520], [0.102, -0.540], [0.094, -0.562], [0.055, -0.590], [0, -0.606]], -0.50, 0.44, 14, L.seatA, swell);
    if (L.stitch) stitches(E, range(-0.44, 0.36, 8).map((y) => q(0.084 * swell(y), y, -0.5095)), [0, 0, 1], L.stitch);
    K.tube([q(0.010, 0.215, -0.452), q(0.060, 0.235, -0.462), q(0.078, 0.300, -0.470), q(0.060, 0.365, -0.462), q(0.010, 0.385, -0.452)], 0.0095, 'dash', 0.3, L.metal.rgb, 0, { sides: 10 });
    // the window and mirror buttons on it, and the latch by the pillar
    pad(E, q(0.052, 0.10, -0.5095), [[0, 1, 0], [-s, 0, 0], [0, 0, 1]], [0.060, 0.022, 0.0035], 0.003, GLASS_DARK, { seg: 1, back: false });
    for (const y of [0.060, 0.092, 0.124, 0.140]) if (y !== 0.140) pad(E, q(0.052, y + 0.004, -0.5050), [[0, 0.97, 0.24], [-s, 0, 0], [0, -0.24, 0.97]], [0.0125, 0.0100, 0.0030], 0.0022, STEEL, { seg: 1, back: false });
    pad(E, q(0.006, 0.452, -0.476), [[0, 1, 0], [0, 0, 1], inn], [0.042, 0.022, 0.005], 0.005, DARK, { seg: 1, back: false });
    K.tube([q(0.016, 0.424, -0.476), q(0.024, 0.446, -0.476), q(0.020, 0.482, -0.478)], [0.0062, 0.0072, 0.0052], 'dash', 0.3, L.metal.rgb, 0, { sides: 8 });
    // the pocket, with its lip in metal, and the speaker ahead of it
    along([[0, -0.752], [0.052, -0.752], [0.060, -0.760], [0.064, -0.840], [0.052, -0.930], [0, -0.960]], -0.52, 0.20, 10, L.side, (y) => Math.min(1, 3.6 * (0.25 + Math.min(y + 0.52, 0.20 - y))));
    K.tube([q(0.030, -0.515, -0.752), q(0.058, -0.42, -0.752), q(0.058, 0.10, -0.752), q(0.030, 0.195, -0.752)], 0.0036, 'dash', 0.3, L.metal.rgb, 0, { sides: 6 });
    const sp = q(0.006, 0.355, -0.800);
    turned(E, sp, inn, [[0, 0.076], [0.009, 0.074], [0.012, 0.068], [0.008, 0.063]], L.metal, 26); turned(E, sp, inn, [[0.007, 0.064], [0.0095, 0.040], [0.0120, 0.018], [0.0125, 0]], RUBBER, 22);
    const Sp = K.panel(add(sp, mul(inn, 0.0115)), [0, 1, 0], [0, 0, 1]);
    for (const [r, m] of [[0.022, 8], [0.036, 13], [0.050, 18]]) for (let i = 0; i < m; i++) Sp.disc(Math.cos(i / m * TAU) * r, Math.sin(i / m * TAU) * r, 0.0032, [58, 60, 66], 0, r > 0.04 ? 0 : 0.0012, 6);
    if (s > 0) { boxPad(E, [x - 0.052, x - 0.040], [-0.36, -0.16], [-0.80, -0.690], 0.003, solid([196, 188, 164]), { seg: 1 }); boxPad(E, [x - 0.036, x - 0.030], [-0.30, -0.06], [-0.80, -0.715], 0.002, solid([92, 116, 128]), { seg: 1 }); }
    // the kick plate. The light line under the pull is the board's, because it carries the alert
    boxPad(E, s < 0 ? [x, x + 0.006] : [x - 0.006, x], [-0.60, 0.44], [P.floor + 0.02, P.floor + 0.075], 0.003, L.metal, { seg: 1 });
    // the grab handle over the window
    K.tube([q(0.020, 0.06, 0.520), q(0.056, 0.10, 0.508), q(0.060, 0.22, 0.504), q(0.056, 0.34, 0.508), q(0.020, 0.38, 0.520)], 0.0095, 'dash', 0.2, (L.handle || L.shroud || RUBBER).rgb, 0, { sides: 10 });
    rigMirror(S, E, s, x);
  }
}
// ⚠ OUTSIDE THE DOOR, AND INSIDE `outboard`: the mirrors this truck's body wears (scripts/shapes/concepts).
function rigMirror(S, E, s, x) {
  const { K, look: L } = S, m = (L.mirrors || ['case', 'case'])[s < 0 ? 0 : 1], mx = x + s * 0.30, y = 0.60, shell = L.mirror || RUBBER;
  if (m === 'camera') {
    K.tube([[x, y - 0.03, 0.02], [x + s * 0.12, y - 0.01, 0.045], [mx - s * 0.04, y, 0.05]], [0.022, 0.017, 0.013], 'dash', 0.1, RUBBER.rgb, 0, { sides: 8 });
    turned(E, [mx, y - 0.05, 0.05], [0, 1, 0], [[0, 0.020], [0.006, 0.028], [0.07, 0.029], [0.11, 0.018], [0.12, 0]], shell, 14);
    turned(E, [mx, y - 0.051, 0.05], [0, -1, 0], [[0, 0.018], [0.004, 0.012], [0.005, 0]], GLASS_DARK, 12);
    return;
  }
  for (const z of [0.31, -0.27]) K.tube([[x, y - 0.04, z], [x + s * 0.12, y, z * 0.9], [mx, y + 0.02, z * 0.72]], 0.0105, 'dash', 0.2, L.metal.rgb, 0, { sides: 8 });
  const w = 0.075, one = (z0, z1) => { pad(E, [mx, y + 0.035, (z0 + z1) / 2], XYZ_AFT, [w, (z1 - z0) / 2, 0.038], 0.022, shell); facing(E, [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [mx + a * (w - 0.010), y - 0.0036, (z0 + z1) / 2 + b * ((z1 - z0) / 2 - 0.010)]), [0, -1, 0], { tone: 'dash', rgb: MIRROR, k: 0.4, emis: 0.32 }); };
  one(-0.215, 0.215); if (m !== 'flat') one(-0.345, -0.235);
}

// ── OVER THE SCREEN ──────────────────────────────────────────────────────────
// Three lockers across the cab with a rolled lower edge, a visor under each end, and the pod between the seats with
// the radio and the lamps in it.
export function rigOverhead(S) {
  const { E, K, P, look: L } = S, xL = P.xCentre - P.halfW, xR = P.xCentre + P.halfW, lamp = S.L.dome ? 1 : 0;
  const y0 = (x) => screenAt(P, x) - (P.rake ?? 0.16) - 0.045, xs = range(xL + 0.085, xR - 0.085, 22);
  const prof = [[0.005, 0.512], [-0.080, 0.506], [-0.112, 0.516], [-0.126, 0.540], [-0.126, 0.612], [-0.112, 0.655]];
  skin(E, xs.map((x) => prof.map(([dy, z]) => [x, y0(x) + dy, z])), (m) => [0, -1, m[2] < 0.53 ? -1.2 : 0], (j) => (j === 3 ? L.strip : L.header));
  for (const [i, x] of [[0, xs[0]], [1, xs[xs.length - 1]]]) facing(E, [...prof.map(([dy, z]) => [x, y0(x) + dy, z]), [x, y0(x) + 0.005, 0.655]], [i ? 1 : -1, 0, 0], L.header);
  for (const z of [0.540, 0.612]) K.tube(xs.map((x) => [x, y0(x) - 0.1268, z]), 0.0022, 'dash', 0.3, L.metal.rgb, 0, { sides: 5 });
  const third = (xs[xs.length - 1] - xs[0]) / 3;
  for (let i = 0; i < 3; i++) {
    const c = xs[0] + third * (i + 0.5), y = y0(c) - 0.1275;
    if (i) K.box(xs[0] + third * i - 0.0014, y0(xs[0] + third * i) - 0.1278, 0.541, xs[0] + third * i + 0.0014, y0(xs[0] + third * i) - 0.1262, 0.611, 'dash', 0, DARK.rgb);
    pad(E, [c, y - 0.004, 0.556], XYZ_AFT, [0.036, 0.0075, 0.0045], 0.0035, L.metal, { back: false }); pad(E, [c, y - 0.0086, 0.555], XYZ_AFT, [0.024, 0.0028, 0.0012], 0.001, DARK, { seg: 1, back: false });
  }
  for (const [x0, x1] of [[xL + 0.13, 0.225], [0.875, xR - 0.13]]) {
    const c = (x0 + x1) / 2, y = y0(c) - 0.045;
    pad(E, [c, y - 0.020, 0.494], [[1, 0, 0], [0, 0.99, 0.12], [0, -0.12, 0.99]].map((v, i) => (i === 2 ? mul(v, -1) : v)), [(x1 - x0) / 2, 0.066, 0.008], 0.007, L.visor || L.headliner);
    K.rod([x0 - 0.012, y + 0.044, 0.500], [x1 + 0.012, y + 0.044, 0.500], 0.0048, 'dash', 0.3, L.metal.rgb, 0, 8);
    if (x0 > 0) { pad(E, [c + 0.06, y - 0.020, 0.4850], [[1, 0, 0], [0, 0.99, 0.12], [0, 0.12, -0.99]], [0.085, 0.040, 0.0012], 0.001, solid([204, 196, 170]), { seg: 1, back: false }); K.box(c + 0.10, y - 0.050, 0.4828, c + 0.115, y + 0.012, 0.4846, 'dash', 0.3, STEEL.rgb); }
  }
  // the pod: its front slopes down toward you with the radio in it
  const px = [0.33, 0.77], pr = [[0.60, 0.655], [0.585, 0.612], [0.55, 0.588], [0.44, 0.578], [0.30, 0.572], [0.265, 0.580], [0.235, 0.655]];
  skin(E, [[px[0] - 0.02, 0.4], [px[0], 1], [px[1], 1], [px[1] + 0.02, 0.4]].map(([x, k]) => pr.map(([y, z]) => [x, y, lerp(0.655, z, k)])), (m) => [(m[0] - 0.55) * 2, 0, -1], L.header);
  // the radio on its face: the channel, and the needle lamps that jump with the engine's noise
  const f = [0, -0.93, -0.36], Rd = K.panel([0.55, 0.2475, 0.6120], [1, 0, 0], [0, -0.36, 0.93], 'dash', 0.2);
  pad(E, [0.55, 0.2500, 0.6140], [[1, 0, 0], [0, -0.36, 0.93], f], [0.150, 0.032, 0.007], 0.006, DARK, { back: false });
  Rd.rect(-0.140, -0.024, 0.140, 0.024, GLASS_DARK.rgb, 0, 0.0055); Rd.text('CH', -0.112, 0.0, 0.013, S.glow, S.on ? 0.6 : 0.05, 0.0062); Rd.digits(-0.080, -0.017, 0.034, '19', S.on ? C.red : [52, 18, 16]);
  // its microphone on a coiled lead
  const mic = [0.300, 0.300, 0.440], coil = range(0, 40, 40).map((i) => { const t = i / 40, a = t * TAU * 7; return [lerp(0.345, mic[0], t) + Math.cos(a) * 0.008, lerp(0.270, mic[1], t) + Math.sin(a) * 0.008, lerp(0.575, mic[2] + 0.034, t) - Math.sin(t * Math.PI) * 0.03]; });
  K.tube(coil, 0.0024, 'dash', 0, RUBBER.rgb, 0, { sides: 4 });
  pad(E, mic, [[1, 0, 0], [0, 0, 1], [0, -1, 0]], [0.024, 0.034, 0.014], 0.011, RUBBER); for (const z of [-0.004, 0.006, 0.016]) K.box(mic[0] - 0.013, mic[1] - 0.0152, mic[2] + z - 0.0016, mic[0] + 0.013, mic[1] - 0.0138, mic[2] + z + 0.0016, 'dash', 0, DARK.rgb);
  // the lamps in its underside: a long one and two to read by
  const glowOf = lamp ? [255, 238, 204] : [86, 86, 80], U = K.panel([0.55, 0.43, 0.5760], [1, 0, 0], [0, -1, 0], 'hdr', -0.2);
  pad(E, [0.55, 0.43, 0.5775], [[1, 0, 0], [0, 1, 0], [0, 0, -1]], [0.120, 0.034, 0.005], 0.0045, L.metal, { back: false }); U.rect(-0.108, -0.024, 0.108, 0.024, glowOf, lamp ? 1 : 0.04, 0.0048);
  for (const x of [0.375, 0.725]) { turned(E, [x, 0.43, 0.5760], [0, 0, -1], [[-0.002, 0.026], [0.006, 0.025], [0.008, 0.021], [0.003, 0.018]], L.metal, 16); K.panel([x, 0.43, 0.5735], [1, 0, 0], [0, -1, 0], 'hdr', -0.2).disc(0, 0, 0.018, glowOf, lamp ? 0.9 : 0.05, 0, 14); }
}

export function rigRadio(S) {
  const Rd = S.K.panel([0.55, 0.2475, 0.6120], [1, 0, 0], [0, -0.36, 0.93], 'dash', 0.2);
  for (let i = 0; i < 8; i++) Rd.lamp(0.020 + i * 0.014, 0.0, 0.0045, 0.010, S.on && i < 2 + ((S.rpm * 7) | 0) % 4, i < 5 ? C.green : C.red);
}

// ── THE SEATS ────────────────────────────────────────────────────────────────
// A pleated cushion between two bolsters, a back the same, a headrest on posts, a belt, and the air base under it.
const PLEATS = 6, HW = 0.262;
function acrossOf(amp, bol) {
  const o = [[-HW + 0.004, -0.14, 0], [-HW - 0.004, -0.05, 0], [-HW + 0.006, bol * 0.45, 0], [-HW + 0.026, bol, 0], [-HW + 0.052, bol * 0.92, 0], [-0.186, 0.004, 0]];
  for (let i = 0; i < PLEATS; i++) { const x = -0.180 + i * 0.060; o.push([x, 0, 1], [x + 0.014, amp, 1], [x + 0.046, amp, 1]); }
  o.push([0.180, 0, 1]);
  return [...o, ...o.slice(0, 6).reverse().map(([x, z]) => [-x, z, 0])];
}
const pleatCol = (j) => j >= 6 && j < 6 + PLEATS * 3;
export function rigSeat(S, cx, A, B) {
  const { E, K, P, look: L } = S, z = P.seatZ, [y0, y1] = P.seatY, cu = acrossOf(0.011, 0.046), bk = acrossOf(0.010, 0.052), paint = (j) => (pleatCol(j) ? B : A), pip = (L.piping || L.metal).rgb;
  // the cushion, rolling over at the front
  const lay = [[y0 - 0.03, 0.004, 1], [y0 + 0.16, -0.008, 1], [y0 + 0.34, -0.006, 1], [y1 - 0.075, 0.002, 1], [y1 - 0.030, -0.006, 0.9], [y1 + 0.000, -0.030, 0.75], [y1 + 0.010, -0.066, 0.55], [y1 + 0.004, -0.125, 0.35]];
  const cushion = lay.map(([y, dz, k]) => cu.map(([x, h]) => [cx + x, y, h < 0 ? z + Math.min(dz, h) : z + dz + h * k]));
  skin(E, cushion, (m) => [(m[0] - cx) * 0.8, m[1] > y1 - 0.02 ? 0.7 : 0, m[2] > z - 0.03 ? 1 : 0], paint);
  for (const j of [5, cu.length - 6]) K.tube(cushion.map((r) => add(r[j], [0, 0, 0.003])), 0.0038, 'seat', 0.2, pip, 0, { sides: 5 });
  // the back, leaning a little, and narrower at the shoulder
  const rise = range(0, 1, 8).map((t) => ({ y: y0 - 0.010 - 0.075 * t - 0.018 * Math.sin(t * Math.PI), z: lerp(z + 0.03, P.backZ, t), w: 1 - 0.13 * t * t, k: t > 0.9 ? 0.6 : 1 }));
  const back = [...rise.map((r) => bk.map(([x, h]) => [cx + x * r.w, r.y + (h < 0 ? h * 0.8 : h * r.k), r.z])), bk.map(([x, h]) => [cx + x * 0.84, y0 - 0.112 + (h < 0 ? h * 0.35 : 0), P.backZ + 0.022])];
  skin(E, back, (m) => [(m[0] - cx) * 0.8, 1, m[2] > P.backZ - 0.01 ? 1.4 : 0], paint);
  for (const j of [5, bk.length - 6]) K.tube(back.slice(0, -1).map((r) => add(r[j], [0, 0.003, 0])), 0.0038, 'seat', 0.2, pip, 0, { sides: 5 });
  skin(E, [rise[0], rise[8]].map((r) => [[cx - HW * r.w, r.y - 0.112, r.z], [cx + HW * r.w, r.y - 0.112, r.z]]), [0, -1, 0], L.side);
  if (P.backZ + 0.22 < P.roof - 0.02) {
    for (const s of [-0.062, 0.062]) K.rod([cx + s, y0 - 0.128, P.backZ - 0.01], [cx + s, y0 - 0.130, P.backZ + 0.075], 0.0062, 'dash', 0.3, L.metal.rgb, 0, 8);
    pad(E, [cx, y0 - 0.128, P.backZ + 0.135], [[1, 0, 0], [0, -0.08, 0.997], [0, 0.997, 0.08]], [0.132, 0.070, 0.038], 0.030, A, { puff: 0.008 });
  }
  // the base: a skirt, and the bellows it rides on
  boxPad(E, [cx - 0.235, cx + 0.235], [y0 + 0.02, y1 - 0.05], [z - 0.175, z - 0.115], 0.014, L.shroud || RUBBER, { seg: 1 });
  turned(E, [cx, (y0 + y1) / 2, P.floor + 0.02], [0, 0, 1], [[0, 0.15], [0.03, 0.165], [0.06, 0.140], [0.09, 0.165], [0.12, 0.140], [0.15, 0.155]], RUBBER, 16);
}
export function rigSeats(S) {
  const { E, K, P, look: L } = S, px = 2 * P.xCentre, z = P.seatZ, y0 = P.seatY[0];
  rigSeat(S, 0, L.seatA, L.seatB); rigSeat(S, px, L.seat2A || L.seatA, L.seat2B || L.seatB);
  for (const [cx, s] of [[0, -1], [px, 1]]) {
    // the belt from the shoulder on the door's side to the buckle, and the reel up on the pillar
    const web = [[cx + s * 0.225, y0 - 0.125, P.backZ + 0.050], [cx + s * 0.205, y0 - 0.020, P.backZ - 0.030], [cx + s * 0.080, y0 + 0.030, -0.22], [cx - s * 0.110, y0 + 0.060, -0.56], [cx - s * 0.238, y0 + 0.070, z + 0.040]];
    skin(E, web.map((p) => [add(p, [-0.017 * s, 0, -0.012]), add(p, [0.017 * s, 0, 0.012])]), [0, 1, 0.1], solid([40, 42, 48], 'fabric'));
    boxPad(E, [cx - s * 0.238 - 0.016, cx - s * 0.238 + 0.016], [y0 + 0.052, y0 + 0.088], [z - 0.03, z + 0.052], 0.006, RUBBER, { seg: 1 }); boxPad(E, [cx - s * 0.238 - 0.010, cx - s * 0.238 + 0.010], [y0 + 0.060, y0 + 0.080], [z + 0.050, z + 0.056], 0.002, solid([190, 44, 36]), { seg: 1 });
    // an arm on the inboard side, down on the passenger's and folded up on the driver's
    const ix = cx - s * (HW + 0.030);
    if (s > 0) boxPad(E, [ix - 0.026, ix + 0.026], [y0 - 0.02, y0 + 0.33], [-0.600, -0.548], 0.018, L.seat2A || L.seatA); else pad(E, [ix, y0 - 0.085, -0.36], [[1, 0, 0], [0, -0.12, 0.99], [0, 0.99, 0.12]], [0.024, 0.165, 0.024], 0.016, L.seatA);
    turned(E, [ix - 0.028, y0 - 0.055, -0.574], [1, 0, 0], [[0, 0.020], [0.004, 0.023], [0.052, 0.023], [0.056, 0.020]], L.metal, 14);
  }
}

// ── THE BACK WALL ── A curtain in real folds drawn to the sides of a buttoned panel, on a rail with rings.
export function rigBack(S) {
  const { E, K, P, look: L } = S, y = P.back, xL = P.xCentre - P.halfW, xR = P.xCentre + P.halfW, z0 = P.floor + 0.30, z1 = 0.105;
  facing(E, [[xL + 0.06, y + 0.004, z0], [xR - 0.06, y + 0.004, z0], [xR - 0.06, y + 0.004, z1], [xL + 0.06, y + 0.004, z1]], [0, 1, 0], L.quilt || L.seatB);
  const drapes = L.curtain === null ? [] : [[xL + 0.04, lerp(xL, xR, 0.31), 9], [lerp(xL, xR, 0.69), xR - 0.04, 9]];
  for (const [a, b, n] of drapes) {
    const m = n * 4, wave = (i, k) => y + 0.040 + Math.sin(i / 4 * TAU) * 0.024 * k;
    skin(E, [[z0, 1.1], [lerp(z0, z1, 0.5), 1], [z1, 0.7]].map(([z, k]) => range(0, m, m).map((i) => [lerp(a, b, i / m), wave(i, k), z])), [0, 1, 0], L.curtain || L.seatB);
    for (let i = 0; i <= n; i++) K.torus([lerp(a, b, i / n), y + 0.045, z1 + 0.010], [0, 1, 0], [0, 0, 1], 0.0125, 0.0018, 10, 'dash', 0.3, L.metal.rgb, 0);
  }
  if (drapes.length) K.rod([xL + 0.02, y + 0.045, z1 + 0.019], [xR - 0.02, y + 0.045, z1 + 0.019], 0.0072, 'dash', 0.3, L.metal.rgb, 0, 10);
  // a padded board along the top, over the rail, with the reading light let into it
  boxPad(E, [xL + 0.05, xR - 0.05], [y, y + 0.060], [0.190, 0.410], 0.022, L.quilt || L.seatB); boxPad(E, [0.36, 0.74], [y + 0.056, y + 0.066], [0.360, 0.384], 0.004, L.metal, { seg: 1 });
  K.box(0.375, y + 0.0655, 0.365, 0.725, y + 0.0675, 0.379, 'dash', 0, S.glow, S.on ? 0.55 : 0.05);
  if (L.bulkhead) L.bulkhead(S, E);
}

// ── ALL OF IT ────────────────────────────────────────────────────────────────
// What truckFit draws in place of the stock parts for a cab with a `look`. Each is memoised on what it reads; the
// wheel and the pedals (rigWheel, rigPedals) are posed instead, so moving them moves faces rather than building them.
export const RIG_PARTS = [rigDash, rigStrip, rigDialCases, rigDials, rigBand, rigConsole, rigLever, rigColumn, rigFloor, rigDoors, rigOverhead, rigRadio, rigSeats, rigBack];

// Odds and ends the four files dress their consoles and bulkheads with.
export function mug(E, K, [x, y, z], paint, inside = solid([52, 34, 22])) {
  turned(E, [x, y, z], [0, 0, 1], [[0, 0.028], [0.003, 0.032], [0.075, 0.034], [0.078, 0.032], [0.066, 0.030]], paint, 16);
  facing(E, range(0, 13, 13).map((i) => [x + Math.cos(i / 14 * TAU) * 0.030, y + Math.sin(i / 14 * TAU) * 0.030, z + 0.066]), [0, 0, 1], inside);
  K.tube([[x + 0.032, y, z + 0.062], [x + 0.052, y, z + 0.058], [x + 0.055, y, z + 0.036], [x + 0.032, y, z + 0.018]], 0.0045, 'dash', 0.2, paint.rgb, 0, { sides: 6, up: [0, 1, 0] });
}
export function flask(E, [x, y, z], body, cap, h = 0.21) {
  turned(E, [x, y, z], [0, 0, 1], [[0, 0.030], [0.004, 0.036], [h * 0.70, 0.036], [h * 0.76, 0.031], [h * 0.77, 0.027]], body, 18);
  turned(E, [x, y, z], [0, 0, 1], [[h * 0.76, 0.0275], [h * 0.775, 0.030], [h * 0.98, 0.028], [h, 0.024], [h, 0]], cap, 18);
}
export { boxPad, facing, range, RUBBER, DARK, STEEL, GLASS_DARK };
