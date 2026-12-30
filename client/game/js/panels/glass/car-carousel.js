// A VEHICLE POUND'S CAROUSEL, THE PART THAT GOES ROUND (client/shared/pound-carousel.js has the numbers and the clock).
//
// The steel frame is the building's own and stands in its mesh (glass/models/vehicle-pound.js). A mesh is captured once and
// never moves, so what moves is drawn here, once a paint from windshield.js, as the roof pads' lifts are: any building
// tile with `building_type: vehicle_pound` near enough to see. That's every seat, and GLASS Lite, with no arm run.
//
// THE PIT is here too, since a building's mesh stops at the ground: a hole in it (`poundHoles`, which windshield.js gives the
// ground's shader), concrete sides going down 10 m, and the cradles that are down there. Only near: further off a dark lid
// lies in the opening and what's under it isn't drawn. The model's own slab has the opening in it at any distance.
//
// SOMEBODY'S OWN VEHICLE comes up on it when they've paid (`v.poundRuns` or world-feed.js poundRuns): a run, whose clock is in
// pound-carousel.js. It's drawn in its own paint, and it drives itself out to where the street will have it parked.
//
// ⚠ BUILT ONCE AND MOVED BY A MATRIX. A vehicle is 1,000 to 2,500 faces, so nothing here is built per frame: each cradle
//    with its vehicle is one kept group (windshield.js bayGroup) made where the bottom of the loop is, and a turn is a new
//    matrix. They're built again when the map window recentres, a new hour doesn't touch them (the GPU lights them), and
//    one cradle a paint, so walking up to a pound never builds ten cars in one frame.
// ⚠ NO GLASS AND NO METAL IN A GROUP (bayGroup's promise), so a windscreen here is a dark pane and not a mirror.
import { CAROUSEL as C, HUB_HIGH, HUB_LOW, PIT_FLOOR, STORED, carouselAt, outAt, outPath, pinAt } from '../../../../shared/pound-carousel.js';
import { TILE_M } from '../../../../shared/world-scale.js';
import { hoverCraft } from '../../../../shared/hover-bikes.js';
import { poundRuns } from '../world-feed.js';
import { aircraftFaces, faceBaseRgb, liveryPalette, standFaces } from '../aircraft3d.js';

const K = 1 / TILE_M;
const FAR = 26, FINE = 4.5;       // tiles: past FAR none of it is drawn; inside FINE a vehicle has its whole body
const PIT_NEAR = 3;               // and inside this the pit is open
const FACE = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] };
const YELLOW = [196, 152, 34], BLACK = [30, 31, 33], DECK = [78, 80, 82], STEEL = [122, 128, 132], WHEEL = [64, 72, 80], WHITE = [214, 214, 206];

// ── FACES, IN THE ARM'S FRAME, METRES ──
// { p, c, n } with `lit` for one that glows. A box by its middle and half sizes, a bar from point to point.
function kit() {
  const list = [];
  const poly = (p, c, lit) => {
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
    const l = Math.hypot(nx, ny, nz) || 1;
    list.push({ p, c, n: [nx / l, ny / l, nz / l], lit });
  };
  // `a` and `b` the ends, `w` half its width, `up` which way its top faces
  const bar = (a, b, w, c, h = w) => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...d) || 1, f = d.map((v) => v / l);
    const u0 = Math.abs(f[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1];
    let r = [f[1] * u0[2] - f[2] * u0[1], f[2] * u0[0] - f[0] * u0[2], f[0] * u0[1] - f[1] * u0[0]];
    const rl = Math.hypot(...r) || 1; r = r.map((v) => v / rl);
    const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    const P = (e, i, j) => [0, 1, 2].map((k) => e[k] + r[k] * w * i + u[k] * h * j);
    const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]], mid = [0, 1, 2].map((k) => (a[k] + b[k]) / 2), was = list.length;
    for (let i = 0; i < 4; i++) { const [p, q] = [ring[i], ring[(i + 1) % 4]]; poly([P(a, ...p), P(b, ...p), P(b, ...q), P(a, ...q)], c); }
    poly(ring.map((q) => P(b, ...q)), c); poly(ring.map((q) => P(a, ...q)), c);
    // ⚠ EVERY FACE TURNED OUT OF THE BAR: one wound backwards is lit from behind.
    for (let i = was; i < list.length; i++) {
      const q = list[i], out = [0, 1, 2].reduce((t, k) => t + q.n[k] * (q.p.reduce((x, p) => x + p[k], 0) / q.p.length - mid[k]), 0);
      if (out < 0) { q.p.reverse(); q.n = q.n.map((x) => -x); }
    }
  };
  return { list, poly, bar };
}
const box = (x, y, z, hx, hy, hz, c, skip = '') => {
  const P = (i, j, k) => [x + hx * i, y + hy * j, z + hz * k], out = [];
  const side = (id, n, p) => { if (!skip.includes(id)) out.push({ p, c, n }); };
  side('e', [1, 0, 0], [P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), P(1, -1, 1)]);
  side('w', [-1, 0, 0], [P(-1, 1, -1), P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1)]);
  side('f', [0, 1, 0], [P(1, 1, -1), P(-1, 1, -1), P(-1, 1, 1), P(1, 1, 1)]);
  side('b', [0, -1, 0], [P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1)]);
  side('t', [0, 0, 1], [P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1)]);
  side('u', [0, 0, -1], [P(-1, 1, -1), P(1, 1, -1), P(1, -1, -1), P(-1, -1, -1)]);
  return out;
};

// ── A CRADLE ── its pins at the origin, so it hangs from [0, 0, 0]: a ribbed floor with a kerb down each side and a
// hazard band across each end, and a yoke at each end up to its pin on the chain.
const SEG7 = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
function digits(n, x, y, z, s) {   // the cradle's number, facing the street, in stencilled bars
  const out = [], str = String(n), w = s * 0.5, t = s * 0.09;
  [...str].forEach((ch, i) => {
    // seen from the street +x is to the right
    const ox = x + (i - (str.length - 1) / 2) * (w + t * 3.4);
    const B = { a: [0, s / 2, w / 2, t], g: [0, 0, w / 2, t], d: [0, -s / 2, w / 2, t], f: [-w / 2, s / 4, t, s / 4], b: [w / 2, s / 4, t, s / 4], e: [-w / 2, -s / 4, t, s / 4], c: [w / 2, -s / 4, t, s / 4] };
    for (const k of SEG7[ch]) { const [cx, cz, hx, hz] = B[k]; out.push({ p: [[ox + cx + hx, y, z + cz - hz], [ox + cx - hx, y, z + cz - hz], [ox + cx - hx, y, z + cz + hz], [ox + cx + hx, y, z + cz + hz]], c: WHITE, n: [0, 1, 0] }); }
  });
  return out;
}
function cradle(i) {
  const [hx, hy] = C.DECK, z = -C.HANG, out = [];
  out.push(...box(0, 0, z - 0.05, hx, hy, 0.05, DECK));
  for (const s of [-1, 1]) out.push(...box(s * (hx - 0.05), 0, z + 0.05, 0.05, hy, 0.05, YELLOW, 'u'));   // the kerbs
  for (const s of [-1, 1]) for (let k = 0; k < 8; k++) {   // the band across each end
    const x0 = -hx + k * hx / 4, y = s * (hy + 0.004);
    const p = [[x0 + hx / 4, y, z - 0.1], [x0, y, z - 0.1], [x0, y, z], [x0 + hx / 4, y, z]];
    out.push({ p: s > 0 ? p : p.slice().reverse(), c: k % 2 ? BLACK : YELLOW, n: [0, s, 0] });
  }
  for (const s of [-1, 1]) {
    const y = s * C.DEEP, k = kit();
    for (const sx of [-1, 1]) {
      k.bar([sx * (hx - 0.04), y, z - 0.08], [sx * (hx - 0.04), y, -0.52], 0.045, YELLOW);
      k.bar([sx * (hx - 0.04), y, -0.52], [0, y, 0], 0.045, YELLOW);
    }
    k.bar([-hx, y, z - 0.03], [hx, y, z - 0.03], 0.05, YELLOW);
    k.bar([0, y - s * 0.05, 0], [0, s * (C.RAIL + 0.04), 0], 0.085, STEEL);   // the pin
    out.push(...k.list);
  }
  // a strip light under the yoke at the street end, so a cradle shows what's on it after dark. It has no normal: it's lit.
  const L = box(0, C.DEEP - 0.12, -0.56, 0.62, 0.035, 0.03, [255, 222, 158]);
  for (const q of L) out.push({ ...q, lit: true });
  // its number, on a plate under the yoke
  const y = C.DEEP + 0.05;
  out.push(...box(0, y, -0.36, 0.30, 0.015, 0.20, BLACK, 'b'), ...digits(i + 1, 0, y + 0.02, -0.36, 0.24));
  return out;
}

// ── A STORED VEHICLE ── stood on the cradle's floor with its nose to the street, its paint gone dull.
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const DUST = [126, 120, 108];
const _cars = new Map();
function car(v, fine) {
  const key = JSON.stringify([v.cls, v.livery || v.base, fine]), had = _cars.get(key);
  if (had) return had;
  if (_cars.size > 40) _cars.clear();   // (everybody's own paint comes through here)
  const pal = liveryPalette(v.livery || { base: v.base, trim: v.trim, pattern: 'bare', finish: 'matte' }, v.cls);
  let faces = [];
  // ⚠ THE FINE FANS ARE LEFT OUT: they're two thirds of a hover car's faces, so the coarse ones stand in.
  try {
    const far = aircraftFaces(v.cls, 0, false, '') || [], near = fine ? standFaces(v.cls, false, '') || [] : null;
    faces = near ? near.filter((f) => f.role !== 'nacelle').concat(far.filter((f) => f.role === 'nacelle')) : far;
  } catch { faces = []; }
  let f0 = 1e9, f1 = -1e9, g0 = 1e9, g1 = -1e9, h0 = 1e9;
  faces = faces.filter((f) => f.p && f.p.length > 2 && f.role !== 'rotor');
  for (const f of faces) for (const p of f.p) { f0 = Math.min(f0, p[0]); f1 = Math.max(f1, p[0]); g0 = Math.min(g0, p[1]); g1 = Math.max(g1, p[1]); h0 = Math.min(h0, p[2]); }
  const s = (hoverCraft(v.cls)?.lengthM || 4.6) / Math.max(1e-6, f1 - f0), z = -C.HANG + 0.005, out = [];
  const paint = hex(/^#[0-9a-f]{6}$/i.test(v.base || '') ? v.base : '#8a8e92');
  for (const f of faces) {
    // fore is toward the street (+y), and then its right side is on the street's left (-x)
    const p = f.p.map(([a, b, c]) => [-(b - (g0 + g1) / 2) * s, (a - (f0 + f1) / 2) * s, z + (c - h0) * s]);
    const base = faceBaseRgb(f, pal) || (f.role === 'nacelle' ? paint.map((x) => x * 0.8) : [110, 112, 114]);
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
    const l = Math.hypot(nx, ny, nz); if (!(l > 1e-9)) continue;
    // dust lies on what faces up, and not much of it on glass
    const k = v.dust * (f.role === 'glass' ? 0.35 : 0.6) * (0.35 + 0.65 * Math.max(0, nz / l));
    out.push({ p, c: base.map((x, i) => x + (DUST[i] - x) * k), n: [nx / l, ny / l, nz / l] });
  }
  _cars.set(key, out);
  return out;
}

// ── A WHEEL ── a sprocket at each end of the axle `hub`, before and behind: a toothed rim, six spokes and a boss.
// THE ARMS a cradle hangs from: from the chain out to the pin, before and behind. Laid out as they are on the right-hand run,
// with the pin at the origin, and turned with the loop as it goes over the wheels.
function arms() {
  const k = kit();
  for (const s of [-1, 1]) {
    const y = s * C.RAIL;
    k.bar([-C.ARM, y, 0], [0.12, y, 0], 0.05, YELLOW, 0.1);
    k.bar([-C.ARM, y, -0.34], [-C.ARM, y, 0.34], 0.06, STEEL, 0.09);
    k.bar([-C.ARM * 0.9, y, 0.28], [-0.5, y, 0.03], 0.035, STEEL);
  }
  return k.list;
}

// ── THE PIT ── about the middle of the loop, z from the yard. Lit by the lamps down its sides, so it's bright where they are and dark at the bottom.
const CONCRETE = [116, 114, 108], WET = [58, 60, 60];
function pit() {
  const [hx, hy] = C.PIT, out = [], bands = [0.08, -1.2, -3.2, -5.4, -7.8, PIT_FLOOR];
  const at = (side, t, z) => (side === 'n' ? [hx * t, -hy, z] : side === 's' ? [-hx * t, hy, z] : side === 'e' ? [hx, hy * t, z] : [-hx, -hy * t, z]);
  const N = { n: [0, 1, 0], s: [0, -1, 0], e: [-1, 0, 0], w: [1, 0, 0] };
  for (const side of 'nsew') {
    for (let i = 0; i + 1 < bands.length; i++) {
      const k = 1.05 - i * 0.17, z0 = bands[i + 1], z1 = bands[i], c = CONCRETE.map((v, j) => v * k + (i > 3 ? (WET[j] - v) * 0.3 : 0));
      out.push({ p: [at(side, 1, z0), at(side, -1, z0), at(side, -1, z1), at(side, 1, z1)].reverse(), c, n: N[side] });
      // a pour line, and rust run down from it
      if (i) { const p = (t, z, o = 0.006) => at(side, t, z).map((v, j) => v + N[side][j] * o); out.push({ p: [p(1, z1 - 0.05), p(-1, z1 - 0.05), p(-1, z1), p(1, z1)].reverse(), c: c.map((v) => v * 0.72), n: N[side] });
        for (const t of [-0.62, 0.18, 0.71]) out.push({ p: [p(t, z1 - 0.9 - t * 0.4), p(t - 0.03, z1 - 0.9 - t * 0.4), p(t - 0.05, z1 - 0.05), p(t + 0.02, z1 - 0.05)].reverse(), c: [c[0] * 0.86, c[1] * 0.68, c[2] * 0.52], n: N[side] }); }
    }
    // the lip, in the hazard paint, and a lamp in a cage every couple of metres down
    for (let i = 0; i < 16; i++) { const p = (t, z) => at(side, t, z).map((v, j) => v + N[side][j] * 0.008), a = 1 - i / 8, b = 1 - (i + 1) / 8; out.push({ p: [p(a, -0.14), p(b, -0.14), p(b, 0.08), p(a, 0.08)].reverse(), c: i % 2 ? BLACK : YELLOW, n: N[side] }); }
    for (const [t, z] of [[0.8, -1.6], [-0.8, -4.2], [0.8, -7]]) { const p = (u, h, o = 0.03) => at(side, u, h).map((v, j) => v + N[side][j] * o), w = 0.045; out.push({ p: [p(t + w, z - 0.34), p(t - w, z - 0.34), p(t - w, z + 0.34), p(t + w, z + 0.34)].reverse(), c: [255, 214, 140], n: N[side], lit: true }); }
  }
  out.push({ p: [[-hx, -hy, PIT_FLOOR], [hx, -hy, PIT_FLOOR], [hx, hy, PIT_FLOOR], [-hx, hy, PIT_FLOOR]], c: WET.map((v) => v * 0.6), n: [0, 0, 1] });
  // the frame carried on down: the spine before and behind, the lower bearings, and the rails the chain runs in
  const Rc = C.R - C.ARM;
  for (const s of [-1, 1]) {
    const y = s * (C.PIT[1] - 0.05), r = s * (C.RAIL + 0.09), k = kit();
    k.bar([0, y, HUB_LOW - 0.6], [0, y, 0.08], 0.13, STEEL, 0.05);
    k.bar([-0.34, y, HUB_LOW], [0.34, y, HUB_LOW], 0.1, STEEL, 0.3);
    for (const sx of [-1, 1]) k.bar([sx * (Rc + 0.1), r, HUB_LOW], [sx * (Rc + 0.1), r, 0.08], 0.07, WHEEL, 0.03);
    for (let i = 0; i < 10; i++) { const a = Math.PI + i / 10 * Math.PI, b = Math.PI + (i + 1) / 10 * Math.PI, q = (t) => [Math.cos(t) * (Rc + 0.1), r, HUB_LOW + Math.sin(t) * (Rc + 0.1)]; k.bar(q(a), q(b), 0.03, WHEEL, 0.07); }
    out.push(...k.list);
  }
  return out;
}
// what lies in the opening from further off
const lid = () => [{ p: [[-C.PIT[0], -C.PIT[1], 0.03], [C.PIT[0], -C.PIT[1], 0.03], [C.PIT[0], C.PIT[1], 0.03], [-C.PIT[0], C.PIT[1], 0.03]], c: [22, 23, 25], n: [0, 0, 1] }];

const WHEEL_N = 24;
function wheels() {
  const out = [], r1 = C.R - C.ARM - 0.08, r0 = r1 - 0.24;
  for (const s of [-1, 1]) {
    const yo = s * (C.RAIL + 0.05), yi = s * (C.RAIL - 0.05);
    const at = (r, a, y) => [Math.sin(a) * r, y, Math.cos(a) * r];
    for (let i = 0; i < WHEEL_N; i++) {
      const a = i / WHEEL_N * Math.PI * 2, b = (i + 1) / WHEEL_N * Math.PI * 2, m = (a + b) / 2;
      for (const [y, ny] of [[yo, s], [yi, -s]]) {
        const p = [at(r0, a, y), at(r1, a, y), at(r1, b, y), at(r0, b, y)];
        out.push({ p, c: WHEEL, n: [0, ny, 0] });
        out.push({ p: [at(r1, a + 0.05, y), at(r1 + 0.12, m, y), at(r1, b - 0.05, y)], c: WHEEL, n: [0, ny, 0] });   // a tooth
      }
      out.push({ p: [at(r1, a, yi), at(r1, a, yo), at(r1, b, yo), at(r1, b, yi)], c: WHEEL, n: [Math.sin(m), 0, Math.cos(m)] });
      out.push({ p: [at(r0, a, yo), at(r0, a, yi), at(r0, b, yi), at(r0, b, yo)], c: WHEEL, n: [-Math.sin(m), 0, -Math.cos(m)] });
    }
    const k = kit();
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; k.bar(at(0.2, a, s * C.RAIL), at(r0 + 0.02, a, s * C.RAIL), 0.05, i ? WHEEL : YELLOW, 0.07); }
    out.push(...k.list);
    const boss = s * (C.RAIL + 0.12);
    out.push({ p: Array.from({ length: 8 }, (_, i) => at(0.36, i / 8 * Math.PI * 2, boss)), c: STEEL, n: [0, s, 0] });
    for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2, b = (i + 1) / 8 * Math.PI * 2, m = (a + b) / 2; out.push({ p: [at(0.36, a, yi), at(0.36, a, boss), at(0.36, b, boss), at(0.36, b, yi)], c: STEEL, n: [Math.sin(m), 0, Math.cos(m)] }); }
  }
  return out;
}

// ── PLACING IT ──
// Points in the arm's frame, metres, about [ax, az] of the loop, into the window's frame about the tile at (tx, ty).
// ⚠ SHADED HERE, BY WHICH WAY A FACE LOOKS. Paint is drawn as the colour it's sent, and a cradle never tips, so a face's
//    share of the sky never changes: bright on top, less down the sides, dark underneath.
const shadeOf = (n) => 0.70 + 0.32 * n[2] + 0.07 * n[1] - 0.05 * n[0];
function records(list, tx, ty, E, ax, az) {
  const rx = E[1], ry = -E[0];   // the arm's +x (windshield.js facePt)
  return list.map((q) => ({
    p: q.p.map((p) => { const x = (C.X + ax + p[0]) * K, y = (C.Y + p[1]) * K; return [tx + x * rx + y * E[0], ty + x * ry + y * E[1], (az + p[2]) * K]; }),
    rgb: q.lit ? q.c : q.c.map((x) => x * shadeOf(q.n)), a: 1, n: q.lit ? null : [q.n[0] * rx + q.n[1] * E[0], q.n[0] * ry + q.n[1] * E[1], q.n[2]], amb: true,   // no `tex`: the kit's materials (-2 and down) take no lamplight, and vehicle paint does
  }));
}
// Along the loop's own x and up, metres.
const slide = (E, dx, dz) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, dx * K * E[1], -dx * K * E[0], dz * K, 1];
// Turned `a` about the axle through `o` (the window's frame), the way that carries its top to the arm's +x.
function turn(E, a, o) {
  const X = [E[1], -E[0], 0], Y = [E[0], E[1], 0], Z = [0, 0, 1], c = Math.cos(a), s = Math.sin(a);
  // where each of the window's own axes goes: the arm's x tips down as its up tips toward x, and the axle (Y) stays put
  const M = [0, 1, 2].map((i) => [0, 1, 2].map((k) => X[i] * (X[k] * c - Z[k] * s) + Y[i] * Y[k] + Z[i] * (Z[k] * c + X[k] * s)));
  const t = [0, 1, 2].map((k) => o[k] - (M[0][k] * o[0] + M[1][k] * o[1] + M[2][k] * o[2]));
  return [...M[0], 0, ...M[1], 0, ...M[2], 0, ...t, 1];
}

const _at = new WeakMap();   // map window → its pounds' cells
function poundsIn(map) {
  let L = _at.get(map);
  if (L) return L;
  L = [];
  for (let j = 0; j < map.length; j++) for (let i = 0; i < (map[j]?.length || 0); i++) if (map[j][i]?.bt === 'vehicle_pound' && !map[j][i].mark) L.push([i, j, map[j][i]]);
  _at.set(map, L);
  return L;
}
const _kept = new Map();     // world tile → { key, slots, low, high, arms, pit, lid }
// Whether the pit at a tile is open to look down, from where the view stands. ⚠ ONE ANSWER for the hole and for what's in it.
const open = (v, wx, wy) => { const mc = v.mapCenter, o = v.mapOffset || {}; return Math.hypot(wx - mc.x - (o.x || 0), wy - mc.y - (o.y || 0)) < PIT_NEAR; };
/** The openings to take out of the ground this frame: [x0, y0, x1, y1] in world tiles, or null (windshield.js, before the ground's drawn). */
export function poundHoles(v) {
  const map = v.map, mc = v.mapCenter;
  if (!map?.length || !mc) return null;
  let out = null;
  for (const [i, j, c] of poundsIn(map)) {
    const n = (map.length - 1) / 2, wx = mc.x + i - n, wy = mc.y + j - n;
    if (!open(v, wx, wy)) continue;
    const E = FACE[c.ent] || FACE.south, x = C.X * K, y = C.Y * K, cx = wx + x * E[1] + y * E[0], cy = wy - x * E[0] + y * E[1];
    const hx = (E[0] ? C.PIT[1] : C.PIT[0]) * K, hy = (E[0] ? C.PIT[0] : C.PIT[1]) * K;
    (out || (out = [])).push([cx - hx, cy - hy, cx + hx, cy + hy]);
  }
  return out;
}
const runAt = (v, wx, wy, now) => (v.poundRuns !== undefined ? v.poundRuns : poundRuns(now))?.reduce((a, r) => (r.x === wx && r.y === wy && now >= r.t0 && !(a && a.t0 > r.t0) ? r : a), null) || null;
/** Whether a pound near enough to watch has its loop turning, for a painter that builds less while nothing moves (glass/foot-worker.js). */
export function carouselTurning(v, now = Date.now(), reach = 5) {
  const map = v?.map, mc = v?.mapCenter;
  if (!map?.length || !mc) return false;
  const n = (map.length - 1) / 2, o = v.mapOffset || {};
  return poundsIn(map).some(([i, j]) => {
    if (Math.hypot(i - n - (o.x || 0), j - n - (o.y || 0)) > reach) return false;
    const x = mc.x + i - n, y = mc.y + j - n, P = carouselAt(now, poundSeed(x, y), runAt(v, x, y, now));
    return P.moving || !!P.run;
  });
}
export const poundSeed = (x, y) => { const f = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453; return f - Math.floor(f); };

/** Every pound's cradles and wheels near the view, into the frame's solids. `H`: { still, group(recs, alpha, xf), eye: [x, y] in the window's frame, lamp }. */
export function drawCarousels(v, H, now = Date.now()) {
  const map = v.map, mc = v.mapCenter;
  if (!map || !mc) return;
  const L = poundsIn(map);
  if (!L.length) return;
  const n = (map.length - 1) / 2;
  let built = 0;
  for (const [i, j, c] of L) {
    const tx = i - n, ty = j - n, d = Math.hypot(tx - H.eye[0], ty - H.eye[1]);
    if (d > FAR) continue;
    const wx = mc.x + tx, wy = mc.y + ty, id = wx + ',' + wy, E = FACE[c.ent] || FACE.south, key = `${mc.x},${mc.y},${c.ent}`;
    let S = _kept.get(id);
    if (!S || S.key !== key) {
      if (_kept.size > 6) _kept.clear();
      const w = wheels(), hub = (z) => { const x = C.X * K, y = C.Y * K; return [tx + x * E[1] + y * E[0], ty - x * E[0] + y * E[1], z * K]; };
      _kept.set(id, S = { key, slots: [], low: records(w, tx, ty, E, 0, HUB_LOW), high: records(w, tx, ty, E, 0, HUB_HIGH), o0: hub(HUB_LOW), o1: hub(HUB_HIGH), oa: hub(0), at: null,
        arms: Array.from({ length: C.N }, () => records(arms(), tx, ty, E, 0, 0)), pit: null, lid: records(lid(), tx, ty, E, 0, 0) });
    }
    const R = H.still ? null : runAt(v, wx, wy, now), P = carouselAt(H.still ? 0 : now, poundSeed(wx, wy), R), down = open(v, wx, wy) && H.hole, alpha = Math.min(1, (FAR - d) / 3);
    if (S.at !== P.s) {
      S.at = P.s;
      S.xf = Array.from({ length: C.N }, (_, k) => { const [x, z] = pinAt(P.s + k * C.PITCH); return slide(E, x, z - (C.DOCK + C.HANG)); });
      // an arm points straight out from the loop, so it's turned about its pin and then carried round
      S.xa = S.xf.map((_, k) => { const p = pinAt(P.s + k * C.PITCH), [ox, oz] = outAt(p), M = turn(E, Math.atan2(-oz, ox), S.oa), t = slide(E, p[0], p[1]); for (const i of [12, 13, 14]) M[i] += t[i]; return M; });
      S.up = S.xf.map((_, k) => pinAt(P.s + k * C.PITCH)[1]);
      const a = -P.s / C.R;
      S.t0 = turn(E, a, S.o0); S.t1 = turn(E, a, S.o1);
    }
    if (down) H.group(S.pit || (S.pit = records(pit(), tx, ty, E, 0, 0)), 1, null); else H.group(S.lid, alpha, null);
    for (let k = 0; k < C.N; k++) {
      if (!down && S.up[k] < -0.2) continue;   // under the lid
      H.group(S.arms[k], alpha, S.xa[k]);
      let G = S.slots[k], fine = d < FINE * (G?.fine ? 1.15 : 1);
      if (fine && !G?.fine && built) fine = false;   // one whole body a paint; a coarse one is a few hundred faces, so the rest come in as that
      if (!G || G.fine !== fine) {
        if (fine) built++;
        const v0 = STORED[k % STORED.length];
        G = S.slots[k] = { fine, recs: records(cradle(k).concat(v0 ? car(v0, fine) : []), tx, ty, E, 0, C.DOCK + C.HANG) };
      }
      H.group(G.recs, alpha, S.xf[k]);
    }
    if (down) H.group(S.low, alpha, S.t0);
    H.group(S.high, alpha, S.t1);
    // What the run is for: theirs, on its cradle till it's stopped, and then out of the gate.
    if (R && P.run && P.run.out < 1 && (down || S.up[P.run.k] > -0.2)) {
      const id = R.id + '|' + (d < FINE);
      if (S.mine?.id !== id) S.mine = { id, recs: records(car({ ...R.look, base: R.look.livery?.base, dust: 0.2 }, d < FINE), tx, ty, E, 0, C.DOCK + C.HANG) };
      const xf = S.xf[P.run.k].slice(), [ax, ay] = outPath(P.run.out, TILE_M), lift = P.run.out > 0 ? 0.12 * Math.min(1, P.run.out * 8, (1 - P.run.out) * 8) : 0;
      xf[12] += (ax * E[1] + ay * E[0]) * K; xf[13] += (-ax * E[0] + ay * E[1]) * K; xf[14] += lift * K;
      H.group(S.mine.recs, alpha, xf);
    }
    // The amber lamps over the way in turn while it does.
    if ((P.moving || P.run) && H.lamp && d < 14) for (const s of [-1, 1]) {
      const on = Math.sin(now / 130 + (s > 0 ? Math.PI : 0)); if (on <= 0) continue;
      const x = (C.X + s * LAMP[0]) * K, y = (C.Y + LAMP[1]) * K;
      H.lamp(tx + x * E[1] + y * E[0], ty - x * E[0] + y * E[1], LAMP[2] * K, '255,170,50', 5, 0.75 * on * alpha);
    }
  }
}
// Where the two turning lamps stand on the frame: out from its middle, forward of it and up, metres. The arm draws the lamps.
export const LAMP = [4.98, 3.56, 3.35];
