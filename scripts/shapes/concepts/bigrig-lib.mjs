// What the four 2076 trucks' exterior scripts share (docs/proposals/hover-rigs.md, "The truck bar").
//
// A truck here is skins, tubes and turned parts rather than boxes: a cab shell with its glass let into
// it, a bonnet, wings over the lift pods, and the running gear a tractor has (tanks, steps, a fifth
// wheel, air lines, stacks). Each body's shape is its own, in its own script; the machinery is here, so
// a pod or a fifth wheel is the same quality on all four.
//
// ⚠ THE AUTHORING FRAME HAS TRUE PROPORTIONS. The street draws a truck's height 1.6 times over
// (vsOf in windshield.js), so a circle written in the mesh's own units comes out an oval. Everything in
// this file and the scripts that use it is written in [f, g, H], where H is the height as drawn, and
// `out` divides it by VS on the way to the mesh. A number that has to agree with the truck block
// (geom, pin, pods) is in mesh units, so it goes through `toH` / `toh`.
//
// f fore, g right, H up. Parts are written for the right-hand side and mirrored.
import { readFileSync, writeFileSync } from 'node:fs';
import { truckFittingParts, vintageAnchors } from '../truck-fittings.mjs';
import { legend } from '../../../client/shared/legend-font.js';
const { formatMesh, validateMesh, compileMesh } = await import('../../../client/shared/vehicle-mesh.js');

export const VS = 1.6;
export const toH = (h) => h * VS, toh = (H) => H / VS;
const rnd = (x, n) => { const k = 10 ** n, v = Math.round(x * k) / k; return Object.is(v, -0) ? 0 : v; };
export const r4 = (x) => rnd(x, 4);
export const r5 = (x) => rnd(x, 5);

// ── Vectors ──
export const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const lerp = (a, b, t) => a + (b - a) * t;
export const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
const DEG = Math.PI / 180;
const newell = (p) => { let x = 0, y = 0, z = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; x += (a[1] - b[1]) * (a[2] + b[2]); y += (a[2] - b[2]) * (a[0] + b[0]); z += (a[0] - b[0]) * (a[1] + b[1]); } return [x, y, z]; };

// ── Part tags ──
export const FINE = { minDetail: 1 };
export const FAR = { maxDetail: 0 };
// The inside of the cab: sent only by a renderer that draws the glass as glass (windshield.js).
export const CABIN = { minDetail: 1, when: 'cabin' };
const TAGS = ['minDetail', 'maxDetail', 'when', 'whenNot', 'anim'];
export const CHROME = [226, 232, 240];
export const ACCENT = [96, 196, 214];

// A skin part from a grid of points in the authoring frame. `o.from` is a point inside the solid, or
// `o.dir` the way a sheet faces: the winding is worked out from it. `o.closed` joins the columns up.
export function skin(name, rows, o = {}) {
  let s = 0;
  const nc = rows[0].length, cols = o.closed ? nc : nc - 1;
  for (let i = 0; i + 1 < rows.length; i++) for (let k = 0; k < cols; k++) {
    const q = [rows[i][k], rows[i][(k + 1) % nc], rows[i + 1][(k + 1) % nc], rows[i + 1][k]], n = newell(q);
    const c = q.reduce((a, v) => add(a, v, 0.25), [0, 0, 0]);
    s += o.dir ? dot(n, o.dir) : dot(n, sub(c, o.from || [0, 0, 0]));
  }
  const p = { kind: 'skin', name, rows: rows.map((r) => r.flatMap((v) => [r4(v[0]), r4(v[1]), r5(v[2] / VS)])) };
  if (o.closed) p.closed = 1;
  if (o.closed && o.caps !== false) p.caps = 1;
  if (s < 0) p.flip = 1;
  if (o.role && o.role !== 'body') p.role = o.role;
  if (o.sh) p.sh = o.sh;
  if (o.bright) { p.role = 'window'; p.tint = CHROME; p.pk = 'bright'; }
  else if (o.glow) { p.role = 'window'; p.tint = ACCENT; p.pk = 'glow'; }
  else if (o.tint) p.tint = o.tint;
  if (o.art) p.art = o.art;
  if (o.paint) p.paint = o.paint;
  for (const k of TAGS) if (o[k] != null) p[k] = o[k];
  return p;
}
export const group = (name, parts, o = {}) => ({ kind: 'group', name, parts: parts.flat(9).filter(Boolean), ...o });
export const mirror = (name, parts) => ({ kind: 'mirror', name, parts: parts.flat(9).filter(Boolean) });

// ── Curves ──
// A curve through every point given, `n` steps between each pair (centripetal Catmull-Rom, which
// doesn't overshoot between points set close together).
export function spline(pts, n = 6, closed = false) {
  const N = pts.length, at = (i) => (closed ? pts[(i + N) % N] : i < 0 ? add(pts[0], sub(pts[0], pts[1])) : i >= N ? add(pts[N - 1], sub(pts[N - 1], pts[N - 2])) : pts[i]);
  const out = [];
  for (let i = 0; i < (closed ? N : N - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const K = (u, v) => Math.max(1e-4, Math.hypot(...sub(v, u)) ** 0.5), t1 = K(a, b), t2 = t1 + K(b, c), t3 = t2 + K(c, d);
    for (let j = 0; j < n; j++) {
      const t = t1 + (t2 - t1) * j / n, L = (u, v, x, y) => mix(u, v, (t - x) / (y - x));
      const A1 = L(a, b, 0, t1), A2 = L(b, c, t1, t2), A3 = L(c, d, t2, t3), B1 = mix(A1, A2, t / t2), B2 = mix(A2, A3, (t - t1) / (t3 - t1));
      out.push(mix(B1, B2, (t - t1) / (t2 - t1)));
    }
  }
  if (!closed) out.push(pts[N - 1].slice());
  return out;
}
// The same for a table of numbers against a key: [[H, a, b, …], …] read at H, smooth and never past its neighbours.
export function table(rows) {
  return (x) => {
    let i = 0; while (i < rows.length - 2 && x > rows[i + 1][0]) i++;
    const A = rows[Math.max(0, i - 1)], B = rows[i], C = rows[i + 1], D = rows[Math.min(rows.length - 1, i + 2)], w = C[0] - B[0], t = Math.max(0, Math.min(1, (x - B[0]) / w));
    return B.slice(1).map((v, k) => {
      const j = k + 1, s = (C[j] - B[j]) / w, sa = A === B ? s : (B[j] - A[j]) / (B[0] - A[0]), sc = D === C ? s : (D[j] - C[j]) / (D[0] - C[0]);
      const m0 = sa * s <= 0 ? 0 : 2 * sa * s / (sa + s), m1 = sc * s <= 0 ? 0 : 2 * sc * s / (sc + s), t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * v + (t3 - 2 * t2 + t) * w * m0 + (3 * t2 - 2 * t3) * C[j] + (t3 - t2) * w * m1;
    });
  };
}

// ── A surface you can put things on ──────────────────────────────────────────
// Rows and columns of points with a normal at each. A panel is a patch of it, a shut line or a trim
// strip follows a path across it, and glass is a patch let in below it, so nothing floats.
export class Grid {
  constructor(P, ref) {
    this.P = P; this.nr = P.length; this.nc = P[0].length; this.ref = ref;
    const N = this.N = P.map((r) => r.map(() => [0, 0, 0]));
    let s = 0;
    const all = [];
    for (let i = 0; i + 1 < this.nr; i++) for (let k = 0; k + 1 < this.nc; k++) {
      const q = [P[i][k], P[i][k + 1], P[i + 1][k + 1], P[i + 1][k]], n = newell(q), c = q.reduce((a, v) => add(a, v, 0.25), [0, 0, 0]);
      s += ref.dir ? dot(n, ref.dir) : dot(n, sub(c, ref.from));
      all.push([i, k, unit(n)]);
    }
    const sg = s < 0 ? -1 : 1;
    for (const [i, k, n] of all) for (const [a, b] of [[i, k], [i, k + 1], [i + 1, k + 1], [i + 1, k]]) N[a][b] = add(N[a][b], n, sg);
    for (const r of N) for (let k = 0; k < r.length; k++) r[k] = unit(r[k]);
  }
  // A point (r, c may be fractions) and `up` off the surface.
  at(r, c, up = 0) {
    const i = Math.max(0, Math.min(this.nr - 2, Math.floor(r))), k = Math.max(0, Math.min(this.nc - 2, Math.floor(c))), u = r - i, v = c - k;
    const B = (A) => mix(mix(A[i][k], A[i][k + 1], v), mix(A[i + 1][k], A[i + 1][k + 1], v), u);
    return up ? add(B(this.P), unit(B(this.N)), up) : B(this.P);
  }
  n(r, c) { const i = Math.max(0, Math.min(this.nr - 2, Math.floor(r))), k = Math.max(0, Math.min(this.nc - 2, Math.floor(c))), u = r - i, v = c - k; return unit(mix(mix(this.N[i][k], this.N[i][k + 1], v), mix(this.N[i + 1][k], this.N[i + 1][k + 1], v), u)); }
  // The rows and columns r0..r1, c0..c1 as a part. `lift` stands it off the surface (below it if negative);
  // `far` also writes every far-th row and column for the distant mesh.
  patch(name, r0, r1, c0, c1, o = {}) {
    const take = (st) => { const R = [], C = []; for (let i = r0; i < r1; i += st) R.push(i); R.push(r1); for (let k = c0; k < c1; k += st) C.push(k); C.push(c1); return R.map((i) => C.map((k) => this.at(i, k, o.lift || 0))); };
    const ref = this.ref.dir ? { dir: this.ref.dir } : { from: this.ref.from };
    if (!o.far) return skin(name, take(o.step || 1), { ...ref, ...o });
    return [skin(name, take(1), { ...ref, ...o, ...FINE }), skin(name + ' (far)', take(o.far), { ...ref, ...o, ...FAR })];
  }
  // Every cell not inside one of `holes` ([r0, r1, c0, c1]), in as few patches as a row-by-row merge gives.
  around(name, r0, r1, c0, c1, holes, o = {}) {
    const cuts = (a, b, i, j) => [...new Set([a, b, ...holes.flatMap((h) => [h[i], h[j]])].filter((x) => x >= a && x <= b))].sort((x, y) => x - y);
    const R = cuts(r0, r1, 0, 1), C = cuts(c0, c1, 2, 3), out = [];
    for (let i = 0; i + 1 < R.length; i++) {
      let run = null;
      for (let k = 0; k + 1 < C.length; k++) {
        const hole = holes.some((h) => R[i] >= h[0] && R[i + 1] <= h[1] && C[k] >= h[2] && C[k + 1] <= h[3]);
        if (hole) { if (run) out.push(run); run = null; } else if (run) run[3] = C[k + 1]; else run = [R[i], R[i + 1], C[k], C[k + 1]];
      }
      if (run) out.push(run);
    }
    return out.flatMap((q) => this.patch(name, ...q, o));
  }
  // A strip `w` wide along a path of [r, c], `lift` off the surface.
  ribbon(name, path, w, lift, o = {}) {
    const p = path.map(([r, c]) => this.at(r, c, lift)), n = path.map(([r, c]) => this.n(r, c));
    const side = p.map((v, i) => { const t = unit(sub(p[Math.min(p.length - 1, i + 1)], p[Math.max(0, i - 1)])); return unit(cross(n[i], t)); });
    return skin(name, [p.map((v, i) => add(v, side[i], w / 2)), p.map((v, i) => add(v, side[i], -w / 2))], { dir: n[Math.floor(n.length / 2)], role: 'strut', ...FINE, ...o });
  }
  // A round trim along a path, half sunk.
  bead(name, path, r, o = {}) { return pipe(name, path.map(([a, c]) => this.at(a, c, o.lift ?? 0)), r, { sides: 6, ...FINE, ...o }); }
  // A hollow let into the surface: a floor `d` below it and four walls. The hole itself is the caller's
  // (`around`), or the skin would cover it.
  recess(name, r0, r1, c0, c1, d, o = {}) {
    const lp = this.loop(r0, r1, c0, c1), out = lp.map(([r, c]) => this.at(r, c)), inn = lp.map(([r, c]) => this.at(r, c, -d));
    const mid = this.at((r0 + r1) / 2, (c0 + c1) / 2);
    const wall = skin(name + ' wall', [out, inn], { from: [0, 0, 0], role: 'strut', paint: 'dark', ...FINE, ...o });
    // the walls face the middle of the hollow
    const q = [out[0], out[1], inn[1], inn[0]], n = newell(q), c = q.reduce((a, v) => add(a, v, 0.25), [0, 0, 0]);
    if (dot(n, sub(mid, c)) < 0) wall.flip = 1; else delete wall.flip;
    return [this.patch(name, r0, r1, c0, c1, { role: 'strut', paint: 'dark', ...FINE, ...o, lift: -d }), wall];
  }
  // The path round a rectangle of the grid.
  loop(r0, r1, c0, c1, step = 1) {
    const L = (a, b) => { const o = [], s = a < b ? step : -step; for (let x = a; s > 0 ? x < b : x > b; x += s) o.push(x); return o; };
    return [...L(c0, c1).map((c) => [r0, c]), ...L(r0, r1).map((r) => [r, c1]), ...L(c1, c0).map((c) => [r1, c]), ...L(r1, r0).map((r) => [r, c0]), [r0, c0]];
  }
}
// A smooth grid through a net of control points: `u` steps between rows, `v` between columns. A control
// row k is grid row k * u, which is where a seam or a panel edge goes.
export function net(ctrl, u, v, ref) {
  const rows = ctrl.map((r) => spline(r, v)), nc = rows[0].length, out = [];
  for (let k = 0; k < nc; k++) spline(rows.map((r) => r[k]), u).forEach((p, i) => { (out[i] ||= [])[k] = p; });
  return new Grid(out, ref);
}

// ── Tubes, turned parts and rounded blocks ───────────────────────────────────
// A round tube along a path, mitred at each bend. `r` may be a list, one a point.
export function pipe(name, pts, r, o = {}) {
  const n = o.sides || 8, R = (i) => (Array.isArray(r) ? r[i] : r);
  let U = null;
  const rings = pts.map((p, i) => {
    const t = unit(sub(pts[Math.min(pts.length - 1, i + 1)], pts[Math.max(0, i - 1)]));
    if (!U) U = unit(cross(t, Math.abs(t[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
    U = unit(sub(U, t.map((x) => x * dot(U, t))));
    const W = cross(t, U);
    // a bend's ring is stretched across the mitre, or the tube pinches there
    let k = 1;
    if (i > 0 && i < pts.length - 1) { const a = unit(sub(p, pts[i - 1])), b = unit(sub(pts[i + 1], p)); k = 1 / Math.max(0.6, Math.sqrt((1 + dot(a, b)) / 2)); }
    return Array.from({ length: n }, (_, j) => { const a = (j + 0.5) / n * 2 * Math.PI; return add(add(p, U, Math.cos(a) * R(i) * k), W, Math.sin(a) * R(i)); });
  });
  const mid = rings[0].map((_, j) => j), c0 = pts[0];
  void mid;
  // wound off its own axis: a point on the first segment is inside
  const p = skin(name, rings, { closed: 1, role: 'strut', from: mix(c0, pts[1], 0.5), ...o });
  // (the sum over a long bent tube can come out the wrong way from one inside point, so the first ring decides)
  const a = rings[0], b = rings[1], q = [a[0], a[1], b[1], b[0]], nn = newell(q), cq = q.reduce((s, v) => add(s, v, 0.25), [0, 0, 0]);
  if (dot(nn, sub(cq, mix(c0, pts[1], 0.5))) < 0) p.flip = 1; else delete p.flip;
  return p;
}
// A part turned about an axis through `c`: `prof` is [[along, radius], …]. `axis` is a direction.
export function lathe(name, c, axis, prof, o = {}) {
  const n = o.sides || 16, t = unit(axis), U = unit(cross(t, Math.abs(t[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), W = cross(t, U);
  const off = o.turn ?? 0.5;
  const rings = prof.map(([x, r]) => Array.from({ length: n }, (_, j) => { const a = (j + off) / n * 2 * Math.PI, rr = Math.max(r, 1e-4); return add(add(add(c, t, x), U, Math.cos(a) * rr), W, Math.sin(a) * rr); }));
  const p = skin(name, rings, { closed: 1, role: 'strut', from: c, ...o });
  // which side is out is the same all along a turned part: the ring order with the axis direction
  const up = prof[prof.length - 1][0] >= prof[0][0] ? 1 : -1;
  const i = prof.findIndex((q, k) => k + 1 < prof.length && Math.abs(prof[k + 1][0] - q[0]) > 1e-6 && prof[k][1] > 1e-3 && prof[k + 1][1] > 1e-3);
  if (i >= 0) {
    const a = rings[i], b = rings[i + 1], q = [a[0], a[1], b[1], b[0]], nn = newell(q), cq = q.reduce((s, v) => add(s, v, 0.25), [0, 0, 0]), ax = add(c, t, (prof[i][0] + prof[i + 1][0]) / 2);
    const along = Math.sign(prof[i + 1][0] - prof[i][0]) * up;
    if (dot(nn, sub(cq, ax)) * along * (o.inside ? -1 : 1) < 0) p.flip = 1; else delete p.flip;
  }
  return p;
}
// A square bar, six faces: for anything too small to show a rounded edge.
export function bar(name, [f0, f1], [g0, g1], [H0, H1], o = {}) {
  const p = { kind: 'box', name, f: [r5(f0), r5(f1)], w: r5((g1 - g0) / 2), z: [r5(H0 / VS), r5(H1 / VS)], g: r5((g0 + g1) / 2) };
  if (o.bright) { p.role = 'window'; p.tint = CHROME; p.pk = 'bright'; } else if (o.glow) { p.role = 'window'; p.tint = ACCENT; p.pk = 'glow'; }
  else { p.role = o.role || 'strut'; if (o.tint) p.tint = o.tint; }
  if (p.role === 'body') delete p.role;
  if (o.paint) p.paint = o.paint;
  p.minDetail = 1;
  for (const k of TAGS) if (o[k] != null) p[k] = o[k];
  return p;
}
export const disc = (name, c, axis, r, o = {}) => lathe(name, c, axis, [[-(o.th ?? 0.0008), r], [o.th ?? 0.0008, r]], o);
// A block with rounded edges, [f0, f1] by [g0, g1] by [H0, H1]. `hold` keeps the flats flat: a second line of
// points just inside each edge, so the shading turns in the edge and not across the face.
export function rbox(name, [f0, f1], [g0, g1], [H0, H1], r, o = {}) {
  const seg = o.seg ?? 1, e = Math.min(r, (f1 - f0) / 2.01, (g1 - g0) / 2.01, (H1 - H0) / 2.01), hold = o.hold ? Math.min(e * 1.2, (g1 - g0) / 4, (H1 - H0) / 4) : 0;
  const ring = (f, ins) => {
    const a0 = g0 + ins, a1 = g1 - ins, b0 = H0 + ins, b1 = H1 - ins, rr = Math.max(1e-5, e - ins), out = [];
    for (const [cg, ch, st] of [[a1 - rr, b1 - rr, 0], [a0 + rr, b1 - rr, 90], [a0 + rr, b0 + rr, 180], [a1 - rr, b0 + rr, 270]]) {
      if (hold) { const d = st * DEG; out.push([f, cg + Math.cos(d) * rr + Math.sin(d) * hold, ch + Math.sin(d) * rr - Math.cos(d) * hold]); }
      for (let k = 0; k <= seg; k++) { const a = (st + 90 * k / seg) * DEG; out.push([f, cg + Math.cos(a) * rr, ch + Math.sin(a) * rr]); }
      if (hold) { const d = (st + 90) * DEG; out.push([f, cg + Math.cos(d) * rr - Math.sin(d) * hold, ch + Math.sin(d) * rr + Math.cos(d) * hold]); }
    }
    return out;
  };
  const rows = [];
  for (let k = 0; k <= seg; k++) { const a = k / seg * Math.PI / 2; rows.push(ring(f0 + e * (1 - Math.sin(a)), e * (1 - Math.cos(a)))); }
  if (hold) rows.push(ring(f0 + e + hold, 0), ring(f1 - e - hold, 0));
  for (let k = seg; k >= 0; k--) { const a = k / seg * Math.PI / 2; rows.push(ring(f1 - e * (1 - Math.sin(a)), e * (1 - Math.cos(a)))); }
  // the ends inset by `e` are the caps, and their corner arcs collapse, so the ring runs from the inset out
  return skin(name, rows, { closed: 1, from: [(f0 + f1) / 2, (g0 + g1) / 2, (H0 + H1) / 2], ...o });
}
// A flat plate between two outlines, or an outline in the f-H plane given a thickness across g.
export function plate(name, outline, g0, g1, o = {}) {
  const c = outline.reduce((a, v) => [a[0] + v[0] / outline.length, a[1] + v[1] / outline.length], [0, 0]);
  return skin(name, [outline.map(([f, H]) => [f, g0, H]), outline.map(([f, H]) => [f, g1, H])], { closed: 1, role: 'strut', from: [c[0], (g0 + g1) / 2, c[1]], ...o });
}
// The same outline laid flat, [f, g] corners between two heights.
export function slab(name, outline, H0, H1, o = {}) {
  const c = outline.reduce((a, v) => [a[0] + v[0] / outline.length, a[1] + v[1] / outline.length], [0, 0]);
  return skin(name, [outline.map(([f, g]) => [f, g, H0]), outline.map(([f, g]) => [f, g, H1])], { closed: 1, role: 'strut', from: [c[0], c[1], (H0 + H1) / 2], ...o });
}

// ── THE CAB SHELL ────────────────────────────────────────────────────────────
// Rings stacked from the sill to the crown, each a half plan from the middle of the front, round the
// corner, down the side and to the middle of the back. The glass, the doors and the pillars are then
// rectangles of one grid, so a window's edge is the panel's edge and the screen wraps to the pillar.
//
//   keys   [[H, F, bow, W, rF, B, rB], …]: at height H the front is at F on the centreline and falls back
//          by `bow` at the side, the half-width is W, the front corner's radius rF, the back at B, its corner rB
//   rows   the heights a ring is wanted at; `sides` functions H → f for the columns down the side
//   roof   { r, crown, n }: the edge's radius, how much the middle stands over it, steps
// `col` names where each run of columns starts: front 0, corner, side, rear, back.
export function cabShell({ keys, rows, sides, roof, nFront = 8, nCorner = 5, nRear = 3, nBack = 4 }) {
  const K = table(keys);
  const half = (H, inset = 0) => {
    const [F0, bow, W0, rF, B0, rB] = K(H), F = F0 - inset, W = W0 - inset, B = B0 + inset;
    const front = (g) => F - bow * (g / W) ** 2, g0 = W - rF, out = [];
    for (let i = 0; i < nFront; i++) { const g = g0 * i / nFront; out.push([front(g), g, H]); }
    const p0 = [front(g0), g0], pc = [front(W) + bow * 0.12, W], p1 = [front(W) - rF, W];
    for (let i = 0; i < nCorner; i++) { const t = i / nCorner, q = (a, b, c) => (1 - t) ** 2 * a + 2 * t * (1 - t) * b + t * t * c; out.push([q(p0[0], pc[0], p1[0]), q(p0[1], pc[1], p1[1]), H]); }
    const sf = [p1[0], ...sides.map((fn) => fn(H)), B + rB];
    for (let i = 1; i < sf.length - 1; i++) sf[i] = Math.max(B + rB + 1e-4 * (sf.length - i), Math.min(p1[0] - 0.004 * i, sf[i]));
    for (const f of sf) out.push([f, W, H]);
    for (let i = 1; i <= nRear; i++) { const a = i / nRear * Math.PI / 2; out.push([B + rB - Math.sin(a) * rB, W - rB + Math.cos(a) * rB, H]); }
    for (let i = 1; i <= nBack; i++) out.push([B, (W - rB) * (1 - i / nBack), H]);
    return out;
  };
  const P = rows.map((H) => half(H)), top = rows[rows.length - 1], n = roof.n ?? 3;
  for (let i = 1; i <= n; i++) { const a = i / n * Math.PI / 2; P.push(half(top, roof.r * (1 - Math.cos(a))).map((v) => [v[0], v[1], top + roof.r * (roof.tall ?? 1) * Math.sin(a)])); }
  // the crown: the last ring drawn in to the centreline, which a half shell can do with no pole
  const rim = P[P.length - 1], hr = rim[0][2], cr = roof.crown || 0;
  for (const s of roof.steps || [0.72, 0.36, 0]) P.push(rim.map((v) => { const k = 1 - s * s, len = roof.lift ? roof.lift(v[0]) : 0; return [v[0], v[1] * s, hr + cr * k + len * k]; }));
  const cen = [(K(top)[0] + K(top)[4]) / 2, 0, (rows[0] + top) / 2];
  const G = new Grid(P, { from: cen });
  const col = { corner: nFront, side: nFront + nCorner, rear: nFront + nCorner + sides.length + 1, back: nFront + nCorner + sides.length + 1 + nRear, end: G.nc - 1 };
  return { G, col, roofRow: rows.length - 1, half, K };
}
// A pane let into a grid: the glass a hair below the skin, a rubber round it, and a bright bead if asked.
// `paint: 'pane'` is what tells the renderer it can be seen through (windshield.js seePane).
export function pane(G, name, r0, r1, c0, c1, o = {}) {
  const lp = G.loop(r0, r1, c0, c1);
  return [
    G.patch(name, r0, r1, c0, c1, { role: 'glass', tint: o.tint || [44, 62, 78], paint: 'pane', lift: -0.0022, ...(o.art ? { art: o.art } : {}), sh: [0.9, 0.05], ...(o.far ? { far: o.far } : FINE) }),
    G.bead(name + ' rubber', lp, 0.0028, { paint: 'rubber', lift: -0.0004, sides: 4 }),
    o.bright && G.bead(name + ' bead', lp, 0.0014, { bright: 1, lift: 0.002 }),
  ];
}

// ── A WING OVER A POD ────────────────────────────────────────────────────────
// A section swept along a path in the f-H plane (`path` [[f, H], …], front to back). `g` is [inner, outer];
// `crown` how far the middle stands up, `skirt` how far the outer edge comes down (a number or a function of
// how far along it is), `n` steps between path points.
export function wing(name, path, [gi, go], { crown = 0.012, skirt = 0.02, n = 4, lip = true, paint = 'hull', far = 3 } = {}) {
  const line = spline(path.map(([f, H]) => [f, 0, H]), n), w = go - gi, sk = typeof skirt === 'function' ? skirt : () => skirt;
  const P = line.map((p, i) => {
    const t = unit(sub(line[Math.min(line.length - 1, i + 1)], line[Math.max(0, i - 1)]));
    let up = [-t[2], 0, t[0]]; if (t[0] > 0) up = up.map((x) => x); else up = up.map((x) => -x);
    const s = sk(i / (line.length - 1)), Q = (g, k) => { const v = add(p, up, k); return [v[0], g, v[2]]; };
    return spline([Q(gi, -0.002), Q(gi + w * 0.22, crown * 0.72), Q(gi + w * 0.52, crown), Q(go - w * 0.16, crown * 0.62), Q(go, -crown * 0.35), Q(go + 0.002, -crown * 0.35 - Math.max(0.002, s))], 2);
  });
  const mid = line[Math.floor(line.length / 2)], G = new Grid(P, { from: [mid[0], (gi + go) / 2, mid[2] - 0.06] });
  const e = G.nc - 1;
  return { G, parts: [
    ...[].concat(G.patch(name, 0, G.nr - 1, 0, e, { paint, far })),
    // the inside, dark, a wall's thickness under it
    G.patch(name + ' liner', 0, G.nr - 1, 0, e, { paint: 'dark', lift: -0.0035, dir: [0, 0, -1], step: 2, ...FINE }),
    lip && G.bead(name + ' lip', range(0, G.nr - 1, G.nr - 1).map((r) => [r, e]), 0.0022, { paint, sides: 4 }),
  ] };
}

// ── LIFT PODS ────────────────────────────────────────────────────────────────
// A ducted fan in a drum where a wheel would be: ribs round the case, a hub and vanes on top, and the emitter
// ring under it that goes out when the truck is parked. `R` its radius, [H0, H1] foot and top. `o.under`: it's
// beneath a wing, so its top isn't built.
export function liftPod(f, g, R, H0, H1, o = {}) {
  const up = [0, 0, 1], h = H1 - H0, c = [f, g, H0], n = o.sides || 16, ribs = o.ribs ?? 12;
  const top = o.under ? [] : [
    lathe('pod throat', c, up, [[h * 0.99, R * 0.76], [h * 0.70, R * 0.70], [h * 0.68, 0.0001]], { sides: n, paint: 'dark', caps: false, inside: 1, ...FINE }),
    ...Array.from({ length: 9 }, (_, i) => { const a = i / 9 * 2 * Math.PI, u = [Math.cos(a), Math.sin(a), 0], s = [-u[1], u[0], 0], p = (r, k, H) => add(add([f, g, H0 + h * H], u, R * r), s, k * R); return skin('pod vane', [[p(0.2, -0.05, 0.74), p(0.2, 0.05, 0.90)], [p(0.72, 0.02, 0.76), p(0.72, 0.26, 0.90)]], { dir: up, role: 'strut', paint: 'steel', ...FINE }); }),
    lathe('pod hub', c, up, [[h * 0.70, R * 0.24], [h * 0.98, R * 0.22], [h * 1.10, R * 0.12], [h * 1.12, 0.0001]], { sides: 10, bright: 1, ...FINE }),
  ];
  return [...top,
    lathe('pod case', c, up, [[h * 0.10, R * 0.90], [h * 0.15, R], [h * 0.32, R], [h * 0.38, R * 0.93], [h * 0.74, R * 0.93], [h * 0.80, R], [h * 0.95, R], [h, R * 0.92], [h, R * 0.74]], { sides: n, paint: 'pod', caps: false, ...FINE }),
    lathe('pod case (far)', c, up, [[h * 0.08, R], [h, R * 0.95]], { sides: 8, paint: 'pod', ...FAR }),
    // the ribs between the two flanges
    ...Array.from({ length: ribs }, (_, i) => { const a = (i + 0.5) / ribs * 2 * Math.PI, u = [Math.cos(a), Math.sin(a), 0], s = [-u[1], u[0], 0], p = (k, r, H) => add(add([f, g, H0 + h * H], u, R * r), s, k); return skin('pod rib', [-0.0016, 0, 0.0016].map((k, j) => [p(k, j === 1 ? 0.995 : 0.92, 0.36), p(k, j === 1 ? 0.995 : 0.92, 0.76)]), { dir: u, role: 'strut', paint: 'pod', ...FINE }); }),
    // the emitter: a lit ring under the case, out when parked
    lathe('emitter ring', c, up, [[0, R * 0.80], [0, R * 0.96], [h * 0.09, R * 0.98], [h * 0.09, R * 0.80]], { sides: n, role: 'window', tint: o.emit || [128, 226, 255], whenNot: 'parked', ...FINE }),
    lathe('emitter shoe', c, up, [[h * 0.02, R * 0.78], [h * 0.12, R * 0.90]], { sides: n, paint: 'dark', ...FINE }),
  ];
}
// The arm that carries a pod: a trunnion block on the frame and a fork down to the case.
export const podArm = (f, g, R, H1, gRail, under) => [
  bar('pod arm', [f - R * 0.30, f + R * 0.30], [gRail, g - R * 0.10], [H1 + 0.002, H1 + 0.013], { paint: 'frame' }), !under &&
  lathe('pod trunnion', [f, g, H1 - 0.002], [0, 0, 1], [[0, R * 0.34], [0.014, R * 0.34], [0.018, R * 0.26]], { sides: 12, paint: 'steel', ...FINE }),
];

// ── TANKS, STEPS AND BOXES ON THE RAILS ──────────────────────────────────────
// A round tank along f with dished ends, two strapped bands and a filler.
export function tank(name, f0, f1, g, H, r, o = {}) {
  const L = f1 - f0, c = [f0, g, H], ax = [1, 0, 0], skinO = o.bright ? { bright: 1 } : { paint: o.paint || 'steel' };
  return [
    lathe(name, c, ax, [[0, r * 0.30], [L * 0.012, r * 0.72], [L * 0.05, r * 0.96], [L * 0.09, r], [L * 0.5, r], [L * 0.91, r], [L * 0.95, r * 0.96], [L * 0.988, r * 0.72], [L, r * 0.30]], { sides: 16, ...skinO, ...FINE }),
    lathe(name + ' (far)', c, ax, [[0, r * 0.9], [L, r * 0.9]], { sides: 8, ...skinO, ...FAR }),
    ...[0.22, 0.78].flatMap((t) => [
      lathe(name + ' strap', [f0 + L * t, g, H], ax, [[-0.0042, r + 0.0004], [-0.0042, r + 0.0024], [0.0042, r + 0.0024], [0.0042, r + 0.0004]], { sides: 16, paint: 'frame', caps: false, ...FINE }),
      bar(name + ' buckle', [f0 + L * t - 0.003, f0 + L * t + 0.003], [g + r + 0.001, g + r + 0.006], [H - 0.004, H + 0.004], { bright: 1 }),
    ]),
    o.cap !== false && lathe(name + ' filler', [f0 + L * 0.62, g + r * 0.55, H + r * 0.80], [0, 0.45, 1], [[0, 0.008], [0.006, 0.008], [0.008, 0.0068], [0.0095, 0.003]], { sides: 12, bright: 1, ...FINE }),
  ];
}
// A tread: a tray with a bright edge and punched ribs, `gi` to `go` wide.
export const step = (name, f0, f1, gi, go, H, o = {}) => [
  rbox(name, [f0, f1], [gi, go], [H - 0.004, H + 0.0025], 0.0015, { role: 'strut', paint: o.paint || 'frame', ...FINE }),
  ...range(f0 + 0.006, f1 - 0.006, o.ribs ?? 6).map((f) => bar(name + ' tread', [f - 0.0012, f + 0.0012], [gi + 0.003, go - 0.003], [H + 0.0022, H + 0.0038], { bright: 1 })),
];
// Grab handle: a bright rail standing off the skin on two feet.
export const grab = (name, pts, r = 0.0026, o = { bright: 1 }) => pipe(name, spline(pts, 4), r, { sides: 8, ...FINE, ...o });

// ── THE CHASSIS ──────────────────────────────────────────────────────────────
// Two channel rails with crossmembers, the deck, the plate the trailer rides on, and the back end.
// `T` is the truck block; everything aft of the cab stays under the trailer's floor (toH(0.085)).
export function chassis(T, o = {}) {
  const [P0, P1] = T.pin, F0 = T.geom.frame0, C0 = T.geom.cab0, pin = (P0 + P1) / 2, W = T.w, gr = W * 0.42, FF = o.fore ?? T.geom.cab1;
  const DECK = toH(0.070), PLATE = toH(0.082);
  const rail = (g0, g1, H0, H1) => rbox('frame rail', [F0, FF], [g0, g1], [H0, H1], 0.0015, { role: 'strut', paint: 'frame' });
  // The fifth wheel, half of it: from under the outer edge over the plate to the jaw. Round the front, straight
  // down the sides, and two ramps either side of the throat the kingpin slides up.
  const RF = P1 - pin, RG = W * 0.40, jaw = 0.0105, back = P0 + 0.006;
  const outer = [...range(0, 90, 8).map((d) => [pin + Math.cos(d * DEG) * RF, Math.sin(d * DEG) * RG]), [pin - RF * 0.35, RG], [pin - RF * 0.72, RG * 0.94], [back, RG * 0.80]];
  const inner = [...range(0, 90, 8).map((d) => [pin + Math.cos(d * DEG) * jaw, Math.sin(d * DEG) * jaw]), [pin - RF * 0.30, jaw], [pin - RF * 0.62, jaw * 1.5], [back, jaw * 3]];
  const plateRows = outer.map(([f, g], i) => { const [fi, gi] = inner[i], dip = i > 9 ? (i - 9) * 0.0028 : 0; return [[f, g, DECK + 0.007 - dip * 0.5], [f, g, PLATE - 0.002 - dip], [lerp(f, fi, 0.06), lerp(g, gi, 0.06), PLATE - dip], [fi, gi, PLATE - dip], [fi, gi, DECK + 0.006 - dip * 0.5]]; });
  return [
    mirror('frame', [
      rail(gr - 0.006, gr + 0.002, toH(0.030), toH(0.066)),
      rbox('rail flange', [F0, FF], [gr - 0.016, gr + 0.004], [toH(0.063), toH(0.068)], 0.001, { role: 'strut', paint: 'frame', ...FINE }),
      ...range(F0 + 0.012, FF - 0.02, 7).map((f) => lathe('rail bolt', [f, gr + 0.002, toH(0.050)], [0, 1, 0], [[0, 0.0024], [0.0020, 0.0018]], { sides: 6, bright: 1, ...FINE })),
      // the deck behind the cab: a tread plate either side of the slot the rails leave
      rbox('deck plate', [F0 + 0.002, C0 + 0.02], [0, W * (o.deckW ?? 0.66)], [toH(0.064), DECK], 0.002, { paint: 'hull', role: 'body' }),
      ...(o.tread === false ? [] : range(F0 + 0.012, C0 - 0.006, 12).flatMap((f) => [0.30, 0.52].map((k) => bar('tread', [f - 0.0012, f + 0.0012], [W * k - 0.012, W * k + 0.012], [DECK - 0.0002, DECK + 0.0014], { paint: 'steel' })))),
      // the plate, its ramps and the jaw
      skin('fifth wheel', plateRows, { role: 'strut', paint: 'steel', dir: [0, 0, 1], ...FINE }),
      skin('fifth wheel rim', [plateRows[plateRows.length - 1].slice(1, 4), plateRows[plateRows.length - 1].slice(1, 4).map((v) => [v[0], v[1], DECK + 0.004])], { role: 'strut', paint: 'steel', dir: [-1, 0, 0], ...FINE }),
      bar('grease', [pin - RF * 0.2, pin + RF * 0.55], [RG * 0.30, RG * 0.52], [PLATE - 0.0002, PLATE + 0.0004], { paint: 'dark' }),
      rbox('fifth wheel stand', [pin - 0.03, pin + 0.03], [gr - 0.012, gr + 0.004], [DECK - 0.002, DECK + 0.008], 0.002, { role: 'strut', paint: 'frame', ...FINE }),
      // the back: the bumper, the lamps in it, a mud flap
      rbox('rear beam', [F0 - 0.010, F0 + 0.004], [0, W * 0.78], [toH(0.036), toH(0.058)], 0.003, { role: 'strut', paint: 'frame' }),
      ...tailLamp(F0 - 0.0105, W * 0.56, toH(0.047), o.lampW ?? 0.030),
      rbox('mud flap', [F0 - 0.012, F0 - 0.008], [W * 0.60, W * 0.98], [toH(0.012), toH(0.040)], 0.001, { role: 'strut', paint: 'rubber', ...FINE }),
      rbox('flap bar', [F0 - 0.013, F0 - 0.007], [W * 0.58, W], [toH(0.039), toH(0.043)], 0.0015, { bright: 1, ...FINE }),
    ]),
    rbox('fifth wheel (far)', [P0, P1], [-W * 0.4, W * 0.4], [DECK, PLATE], 0.003, { role: 'strut', paint: 'steel', ...FAR }),
    ...range(F0 + 0.03, FF - 0.03, 3).map((f) => rbox('crossmember', [f - 0.006, f + 0.006], [-gr, gr], [toH(0.036), toH(0.056)], 0.0015, { role: 'strut', paint: 'frame', ...FINE })),
    // a lit ring round the jaw on a bare plate; a hitched box sits down over it
    lathe('coupling ring', [pin, 0, PLATE], [0, 0, 1], [[0, 0.020], [0.0022, 0.0195], [0.0022, 0.0165], [0, 0.016]], { sides: 20, glow: 1, whenNot: 'trailer', caps: false, ...FINE }),
    rbox('number plate', [F0 - 0.0125, F0 - 0.0105], [-0.022, 0.022], [toH(0.0405), toH(0.0525)], 0.0006, { role: 'strut', paint: 'plate', ...FINE }),
  ];
}
// A tail lamp: a bright bezel round a stop lamp, an indicator and a white reverser.
export const tailLamp = (f, g, H, w = 0.030) => [
  rbox('tail bezel', [f - 0.002, f + 0.002], [g - w / 2 - 0.002, g + w / 2 + 0.002], [H - 0.0095, H + 0.0095], 0.002, { bright: 1, ...FINE }),
  ...[[0, 0.52, [214, 44, 36]], [0.54, 0.80, [240, 150, 40]], [0.82, 1, [236, 236, 228]]].map(([a, b, tint]) => rbox('tail lamp', [f - 0.0045, f], [g + w / 2 - w * b + 0.001, g + w / 2 - w * a - 0.001], [H - 0.0075, H + 0.0075], 0.0012, { role: 'window', tint })),
];
// The two air lines and the power cable, sprung between the cab's back and the deck, on a bare tractor.
export function airLines(f, H0, H1, gs = [-0.030, 0, 0.030]) {
  const col = ['redline', 'blueline', 'dark'];
  return gs.map((g, i) => {
    const turns = 5, pts = [], per = 6;
    pts.push([f, g, H1]);
    for (let k = 0; k <= turns * per; k++) { const a = k / per * 2 * Math.PI, t = k / (turns * per); pts.push([f - 0.010 + Math.cos(a) * 0.006, g + Math.sin(a) * 0.006, lerp(H1 - 0.02, H0 + 0.012, t)]); }
    pts.push([f - 0.016, g, H0]);
    return pipe('air line', pts, 0.0018, { sides: 3, paint: col[i % 3], whenNot: 'trailer', ...FINE });
  });
}

// ── STACKS, HORNS, MIRRORS, LAMPS ────────────────────────────────────────────
// An exhaust: the pipe, a slotted guard round its middle and a cut mouth turned out. Upright at (f, g).
export function stack(f, g, H0, H1, r, o = {}) {
  const c = [f, g, H0], up = [0, 0, 1], L = H1 - H0, G0 = L * (o.g0 ?? 0.24), G1 = L * (o.g1 ?? 0.70), look = o.paint ? { paint: o.paint } : { bright: 1 };
  return [
    lathe('stack', c, up, [[0, r * 1.15], [L * 0.03, r * 1.15], [L * 0.035, r], [L * 0.985, r], [L, r * 1.06], [L, r * 0.86], [L * 0.94, r * 0.84]], { sides: 14, caps: false, ...look, ...FINE }),
    lathe('stack (far)', c, up, [[0, r], [L, r]], { sides: 6, ...look, ...FAR }),
    lathe('stack throat', c, up, [[L * 0.95, r * 0.84], [L * 0.949, 0.0001]], { sides: 14, paint: 'dark', caps: false, ...FINE }),
    // the guard: slotted staves held by three bands
    ...Array.from({ length: 10 }, (_, i) => { const a = (i + 0.5) / 10 * 2 * Math.PI, u = [Math.cos(a), Math.sin(a), 0], s = [-u[1], u[0], 0], k = r * 0.22, p = (x, H) => add(add([f, g, H0 + H], u, r * 1.36), s, x); return skin('guard stave', [[p(-k, G0), p(k, G0)], [p(-k, G1), p(k, G1)]], { dir: u, role: 'strut', paint: o.guard || 'steel', ...FINE }); }),
    ...[G0, (G0 + G1) / 2, G1].map((x) => lathe('guard band', [f, g, H0 + x], up, [[-0.003, r * 1.36], [-0.003, r * 1.44], [0.003, r * 1.44], [0.003, r * 1.36]], { sides: 12, caps: false, ...look, ...FINE })),
  ];
}
// A trumpet horn along f, mouth forward at `f1`.
export const horn = (f0, f1, g, H, r = 0.010) => [
  lathe('horn', [f0, g, H], [1, 0, 0], [[0, r * 0.30], [(f1 - f0) * 0.5, r * 0.34], [(f1 - f0) * 0.8, r * 0.55], [(f1 - f0) * 0.95, r * 0.88], [f1 - f0, r], [(f1 - f0) * 0.96, r * 0.80], [(f1 - f0) * 0.75, r * 0.36]], { sides: 14, bright: 1, caps: false, ...FINE }),
  lathe('horn driver', [f0 - 0.008, g, H], [1, 0, 0], [[0, r * 0.4], [0.002, r * 0.62], [0.008, r * 0.62], [0.010, r * 0.34]], { sides: 12, paint: 'dark', ...FINE }),
  rbox('horn foot', [f0 + 0.004, f0 + 0.010], [g - 0.003, g + 0.003], [H - r * 1.4, H], 0.001, { bright: 1, ...FINE }),
];
// A big two-glass mirror on a bracket: the case at [f, g] with its glass looking aft.
export function mirrors(f, gDoor, g, H0, H1, o = {}) {
  const w = o.w ?? 0.017, look = o.bright ? { bright: 1 } : { paint: o.paint || 'hull', role: 'body' }, m = lerp(H0, H1, 0.30);
  return [
    ...[lerp(H0, H1, 0.10), lerp(H0, H1, 0.90)].map((H) => pipe('mirror arm', spline([[f - 0.004, gDoor, H - 0.002], [f + 0.006, lerp(gDoor, g, 0.5), H], [f + 0.003, g - w * 0.2, H]], 4), 0.0021, { sides: 6, ...(o.arm ? { paint: o.arm } : { bright: 1 }), ...FINE })),
    rbox('mirror case', [f - 0.004, f + 0.011], [g - w, g + w], [H0, H1], 0.005, { seg: 2, hold: 1, ...look, ...FINE }),
    rbox('mirror case (far)', [f - 0.004, f + 0.011], [g - w, g + w], [H0, H1], 0.004, { ...look, ...FAR }),
    rbox('mirror glass', [f - 0.0055, f - 0.0035], [g - w + 0.0025, g + w - 0.0025], [m + 0.001, H1 - 0.003], 0.0015, { role: 'window', tint: [150, 176, 196], ...FINE }),
    rbox('mirror glass low', [f - 0.0055, f - 0.0035], [g - w + 0.0025, g + w - 0.0025], [H0 + 0.003, m - 0.001], 0.0015, { role: 'window', tint: [134, 160, 180], ...FINE }),
    rbox('mirror light', [f + 0.0105, f + 0.0122], [g + w * 0.1, g + w - 0.003], [H1 - 0.012, H1 - 0.008], 0.0006, { role: 'window', tint: [240, 160, 50], ...FINE }),
  ];
}
// A camera stalk in place of a mirror.
export const camera = (f, gDoor, g, H, o = {}) => [
  pipe('camera arm', spline([[f - 0.010, gDoor - 0.002, H - 0.010], [f - 0.002, lerp(gDoor, g, 0.55), H - 0.003], [f, g, H]], 4), [0.0052, 0.005, 0.0047, 0.0044, 0.0041, 0.0038, 0.0036, 0.0034, 0.0034], { sides: 8, paint: o.paint || 'carbon', ...FINE }),
  lathe('camera pod', [f - 0.016, g, H], [1, 0, 0], [[0, 0.0052], [0.002, 0.0072], [0.018, 0.0076], [0.027, 0.0058], [0.032, 0.0022]], { sides: 12, paint: o.cap || 'hull', role: 'body', ...FINE }),
  lathe('camera lens', [f - 0.0165, g, H], [-1, 0, 0], [[0, 0.0046], [0.0012, 0.004], [0.002, 0.0015]], { sides: 12, role: 'window', tint: [40, 70, 110], ...FINE }),
];
// A round headlamp looking along f: bezel, reflector, bulb and lens ribs. `r` its radius.
export const roundLamp = (f, g, H, r, o = {}) => [
  lathe('lamp shell', [f - r * 1.5, g, H], [1, 0, 0], [[0, r * 0.35], [r * 0.3, r * 0.72], [r * 0.9, r * 1.04], [r * 1.45, r * 1.10]], { sides: 18, ...(o.shell ? { paint: o.shell, role: 'body' } : { bright: 1 }), ...FINE }),
  lathe('lamp bezel', [f, g, H], [1, 0, 0], [[-r * 0.12, r * 1.08], [r * 0.06, r * 1.14], [r * 0.16, r * 1.02], [r * 0.06, r * 0.92]], { sides: 18, bright: 1, caps: false, ...FINE }),
  lathe('headlamp', [f, g, H], [1, 0, 0], [[0, r * 0.94], [r * 0.10, r * 0.72], [r * 0.16, r * 0.36], [r * 0.17, 0.0001]], { sides: 16, role: 'window', tint: o.tint || [250, 244, 222], caps: false }),
  ...(o.ring ? [lathe('lamp ring', [f + r * 0.10, g, H], [1, 0, 0], [[0, r * 0.84], [r * 0.10, r * 0.80], [r * 0.10, r * 0.70], [0, r * 0.66]], { sides: 18, glow: 1, caps: false, ...FINE })] : []),
];
// A clearance lamp: an amber lens on a bright foot. The foot sits on the surface at `p`, `n` its normal.
export const marker = (p, n = [0, 0, 1], r = 0.0052, tint = [240, 168, 70]) => [
  lathe('marker foot', p, n, [[-0.001, r * 1.25], [0.0020, r * 1.05]], { sides: 8, bright: 1, ...FINE }),
  lathe('marker lamp', p, n, [[0.0018, r * 0.95], [0.0056, r * 0.80], [0.0084, 0.0001]], { sides: 8, role: 'window', tint, caps: false, ...FINE }),
];
// A row of rivets or bolts along a path of points with one normal.
export const rivets = (name, pts, n, r = 0.0017, o = { paint: 'steel' }) => pts.map((p) => lathe(name, p, n, [[0, r], [r * 0.7, r * 0.8], [r, 0.0001]], { sides: 6, role: 'strut', caps: false, ...FINE, ...o }));
// A wiper lying on a screen: arm and blade along the glass at `lift`.
export const wiper = (G, [r0, c0], [r1, c1], [b0, b1]) => [
  pipe('wiper arm', [G.at(r0, c0, 0.002), G.at(lerp(r0, r1, 0.5), lerp(c0, c1, 0.5), 0.0045), G.at(r1, c1, 0.003)], [0.0016, 0.0013, 0.001], { sides: 5, paint: 'dark', ...FINE }),
  pipe('wiper blade', range(0, 1, 8).map((t) => G.at(lerp(b0[0], b1[0], t), lerp(b0[1], b1[1], t), 0.0016)), 0.0012, { sides: 4, paint: 'dark', ...FINE }),
];

// ── INSIDE THE CAB ───────────────────────────────────────────────────────────
// What you see through the glass: a floor, a lining, two seats, the dash with its screens lit, the wheel, and a
// bunk where the cab has room for one. A stand-in for the walk-in cab at the scale of the outside; the seat
// itself is drawn by client/shared/interior-<id>.js. Sent only where the glass is glass (CABIN).
export function cabInside({ back, dash, W, floor, belt, roof, gSeat = 0.066, seatF, wheel, bunk = 0, screens = 2, tier = 2 }) {
  const sF = seatF ?? back + 0.055, S = floor + 0.062, cu = 0.030;
  const seat = (g) => [
    rbox('seat base', [sF - 0.016, sF + 0.020], [g - cu * 0.6, g + cu * 0.6], [floor, S - 0.012], 0.004, { role: 'strut', paint: 'cabdark', ...CABIN }),
    rbox('seat cushion', [sF - 0.026, sF + 0.032], [g - cu, g + cu], [S - 0.014, S + 0.006], 0.007, { seg: 2, role: 'strut', paint: 'cabseat', ...CABIN }),
    skin('seat back', range(0, 1, 5).map((t) => { const H = S + 0.004 + t * 0.082, f = sF - 0.026 - t * 0.014, w = cu * (1 - 0.16 * t * t), d = 0.011 * (1 - 0.3 * t); return range(0, 330, 11).map((a) => [f + Math.cos(a * DEG) * d, g + Math.sign(Math.sin(a * DEG)) * Math.abs(Math.sin(a * DEG)) ** 0.6 * w, H]); }), { closed: 1, role: 'strut', paint: 'cabseat', from: [sF - 0.032, g, S + 0.04], ...CABIN }),
    rbox('head rest', [sF - 0.048, sF - 0.034], [g - cu * 0.5, g + cu * 0.5], [S + 0.090, S + 0.108], 0.005, { seg: 2, role: 'strut', paint: 'cabseat', ...CABIN }),
  ];
  const dH = belt - 0.004;
  return [
    skin('cab floor', [[[back + 0.004, -W * 0.94, floor], [back + 0.004, W * 0.94, floor]], [[dash + 0.03, -W * 0.94, floor], [dash + 0.03, W * 0.94, floor]]], { dir: [0, 0, 1], role: 'strut', paint: 'cabdark', ...CABIN }),
    skin('dash', [[dash + 0.050, dH], [dash + 0.004, dH + 0.003], [dash - 0.010, dH - 0.004], [dash - 0.014, dH - 0.016], [dash + 0.004, dH - 0.044], [dash + 0.016, floor + 0.03]].map(([f, H]) => range(-1, 1, 8).map((k) => [f - 0.012 * k * k, k * W * 0.93, H])), { dir: [-1, 0, 1], role: 'strut', paint: 'cabtrim', ...CABIN }),
    ...seat(-gSeat), ...seat(gSeat),
    // the wheel, on the left
    pipe('wheel rim', Array.from({ length: 17 }, (_, i) => { const a = i / 16 * 2 * Math.PI, w = wheel || dash - 0.024, r = 0.021; return [w - Math.sin(a) * r * 0.62, -gSeat + Math.cos(a) * r, belt - 0.012 + Math.sin(a) * r * 0.78]; }), 0.0026, { sides: 6, paint: 'cabdark', caps: false, ...CABIN }),
    pipe('wheel spoke', [[(wheel || dash - 0.024), -gSeat - 0.020, belt - 0.012], [(wheel || dash - 0.024) + 0.003, -gSeat, belt - 0.013], [(wheel || dash - 0.024), -gSeat + 0.020, belt - 0.012]], 0.0024, { sides: 5, paint: 'steel', ...CABIN }),
    pipe('wheel column', [[(wheel || dash - 0.024) + 0.003, -gSeat, belt - 0.013], [dash + 0.006, -gSeat, belt - 0.034]], 0.0046, { sides: 6, paint: 'cabdark', ...CABIN }),
    // the screens, lit
    ...(screens ? [
      skin('dash cluster', [[[dash - 0.0125, -gSeat - 0.028, dH - 0.0005], [dash - 0.0125, -gSeat + 0.030, dH - 0.0005]], [[dash - 0.0155, -gSeat - 0.028, dH - 0.0165], [dash - 0.0155, -gSeat + 0.030, dH - 0.0165]]], { dir: [-1, 0, 0.3], glow: 1, ...CABIN }),
      screens > 1 && skin('dash screen', [[[dash - 0.013, -0.018, dH + 0.012], [dash - 0.013, 0.034, dH + 0.012]], [[dash - 0.016, -0.018, dH - 0.016], [dash - 0.016, 0.034, dH - 0.016]]], { dir: [-1, 0, 0.2], glow: 1, ...CABIN }),
    ] : []),
    bunk && rbox('bunk', [back + 0.006, back + bunk], [-W * 0.90, W * 0.90], [floor + 0.05, floor + 0.074], 0.006, { role: 'strut', paint: 'cabseat', ...CABIN }),
    bunk && rbox('pillow', [back + 0.010, back + bunk - 0.008], [W * 0.46, W * 0.84], [floor + 0.073, floor + 0.086], 0.005, { seg: 2, role: 'strut', paint: 'plate', ...CABIN }),
    tier > 1 && skin('cab lamp', [[[back + 0.05, -W * 0.6, roof - 0.010], [back + 0.05, W * 0.6, roof - 0.010]], [[back + 0.054, -W * 0.6, roof - 0.010], [back + 0.054, W * 0.6, roof - 0.010]]], { dir: [0, 0, -1], glow: 1, ...CABIN }),
  ];
}
// The lining behind the shell's solid panels: a coarse copy of it, turned to face in.
export const lining = (shell, r0, r1, holes) => shell.G.around('cab lining', r0, r1, 0, shell.col.end, holes, { role: 'strut', paint: 'cabtrim', lift: -0.006, step: 2, ...CABIN }).map((p) => { if (p.flip) delete p.flip; else p.flip = 1; return p; });

// ── A STANDARD BOX TRAILER ───────────────────────────────────────────────────
// The box a tractor pulls when its trailer has no body of its own: the stock box's floor, roof, length and
// nose (`S`), with ribs, rails, rear doors, landing legs, a side guard and pods with the tractors' own cases.
export function boxTrailer(S, o = {}) {
  const { front, back, w, floor, roof, nose } = S, H0 = toH(floor), H1 = toH(roof), when = { when: 'trailer' }, F = { ...when, ...FINE }, L = front - back;
  // ⚠ No paint slot: a plain body face on a trailer takes the trailer's own colour (`deck`), which the server sends.
  // A slot can only be base, trim or fixed, and on `base` every box came out in its tractor's paint.
  const D = { role: 'body' };
  // plan: straight sides, the front corners taken off to clear the cab
  const plan = [[front, 0], [front, nose], [front - 0.016, lerp(nose, w, 0.5)], [front - 0.030, w], ...range(front - 0.05, back + 0.02, 10).map((f) => [f, w]), [back, w], [back, 0]];
  const at = (H) => plan.map(([f, g]) => [f, g, H]);
  const ribs = range(front - 0.040, back + 0.022, o.ribs ?? 17);
  const G = [];
  G.push(mirror('trailer box', [
    skin('box side', [at(H0 + 0.010), at(lerp(H0, H1, 0.25)), at(lerp(H0, H1, 0.5)), at(lerp(H0, H1, 0.75)), at(H1 - 0.008)], { from: [(front + back) / 2, 0, (H0 + H1) / 2], ...D, ...when }),
    skin('box roof', [at(H1), at(H1).map((v) => [v[0], v[1] * 0.5, H1 + 0.003]), at(H1).map((v) => [v[0], 0, H1 + 0.004])], { dir: [0, 0, 1], ...D, ...when }),
    skin('box floor', [at(H0), at(H0).map((v) => [v[0], 0, H0])], { dir: [0, 0, -1], role: 'strut', paint: 'frame', ...when }),
    ...ribs.map((f) => bar('box rib', [f - 0.0026, f + 0.0026], [w - 0.001, w + 0.0032], [H0 + 0.012, H1 - 0.010], { ...D, ...F })),
    rbox('top rail', [back, front - 0.030], [w - 0.004, w + 0.0042], [H1 - 0.011, H1 + 0.001], 0.002, { role: 'strut', paint: 'steel', ...F }),
    rbox('bottom rail', [back, front - 0.030], [w - 0.004, w + 0.0046], [H0 - 0.001, H0 + 0.013], 0.002, { role: 'strut', paint: 'steel', ...F }),
    ...range(front - 0.05, back + 0.05, 4).flatMap((f) => [bar('side marker', [f - 0.005, f + 0.005], [w + 0.004, w + 0.0062], [H0 + 0.003, H0 + 0.0085], { role: 'window', tint: [240, 160, 50], ...F })]),
    // a light line under the rail
    rbox('box light line', [back + 0.01, front - 0.05], [w + 0.0038, w + 0.0050], [H0 + 0.0095, H0 + 0.0112], 0.0004, { glow: 1, ...F }),
    // the doors at the back: a leaf, its hinges and its lock bars
    rbox('box door', [back - 0.0045, back], [0.0015, w - 0.007], [H0 + 0.014, H1 - 0.013], 0.0016, { ...D, ...F }),
    ...[0.30, 0.66].map((k) => pipe('lock bar', [[back - 0.008, w * k, H0 + 0.006], [back - 0.008, w * k, H1 - 0.008]], 0.0021, { sides: 6, bright: 1, ...F })),
    ...[0.30, 0.66].map((k) => rbox('lock handle', [back - 0.0115, back - 0.0085], [w * k - 0.002, w * k + 0.018], [H0 + 0.040, H0 + 0.045], 0.001, { role: 'strut', paint: 'steel', ...F })),
    ...range(H0 + 0.03, H1 - 0.03, 3).map((H) => rbox('door hinge', [back - 0.0075, back - 0.002], [w - 0.014, w + 0.003], [H - 0.0028, H + 0.0028], 0.001, { role: 'strut', paint: 'steel', ...F })),
    rbox('rear frame', [back - 0.003, back + 0.006], [w - 0.007, w + 0.0046], [H0, H1], 0.0018, { role: 'strut', paint: 'steel', ...F }),
    ...tailLamp(back - 0.0035, w * 0.74, H0 - 0.006, 0.034).map((p) => ({ ...p, when: 'trailer' })),
    rbox('rear bumper', [back - 0.002, back + 0.006], [0, w * 0.92], [toH(0.034), toH(0.044)], 0.002, { role: 'strut', paint: 'steel', ...when }),
    rbox('bumper post', [back, back + 0.006], [w * 0.52, w * 0.60], [toH(0.040), H0], 0.0015, { role: 'strut', paint: 'frame', ...F }),
    // landing legs, wound up
    ...[0].flatMap(() => { const f = front - L * 0.24; return [rbox('landing leg', [f - 0.006, f + 0.006], [w * 0.52, w * 0.64], [toH(0.034), H0], 0.0016, { role: 'strut', paint: 'frame', ...F }), rbox('leg foot', [f - 0.012, f + 0.012], [w * 0.46, w * 0.70], [toH(0.029), toH(0.034)], 0.002, { role: 'strut', paint: 'steel', ...F })]; }),
    rbox('trailer rail', [back + 0.004, front - 0.03], [w * 0.34, w * 0.42], [H0 - 0.022, H0], 0.0015, { role: 'strut', paint: 'frame', ...when }),
    // the side guard between the legs and the pods
    ...[0.36, 0.70].map((k) => rbox('side guard', [front - L * 0.60, front - L * 0.30], [w - 0.004, w], [lerp(toH(0.030), H0, k) - 0.004, lerp(toH(0.030), H0, k) + 0.004], 0.0012, { role: 'strut', paint: 'steel', ...F })),
    ...S.pods.flatMap(([f, g, R]) => liftPod(f, Math.abs(g), R, toH(0.016), H0 - 0.014, { sides: 14, ribs: 10, under: 1 }).map((p) => ({ ...p, when: 'trailer' }))),
  ]));
  return group('trailer', G);
}

// ── SCREEN FITTINGS ──────────────────────────────────────────────────────────
// The mesh, the slit plate and the sun strip, laid on the curved glass. truck-fittings.mjs lays them as flat
// quads across a flat screen, which on a bowed one go through the glass in the middle. `q` is the pane's
// [r0, r1, c0, c1] on the shell's grid (half of it: these are mirrored).
export function screenKit(G, [r0, r1, c0, c1], names) {
  const rows = range(r0, r1, 6), cols = (t) => lerp(c0, c1, t), R = (t) => lerp(r0, r1, t), L = 0.006;
  const strip = (code, t0, t1, a, b, o) => { const n = 6; return skin(names[code], [t0, (t0 + t1) / 2, t1].map((t) => range(a, b, n).map((k) => G.at(R(t), cols(k), L))), { ...(G.ref.dir ? { dir: G.ref.dir } : { from: G.ref.from }), when: 'fit_' + code, ...o }); };
  return mirror('screen fittings', [
    ...range(0, 1, 5).map((k) => ({ ...pipe(names.zm, rows.map((r) => G.at(r, cols(k), L)), 0.0014, { sides: 4, paint: 'steel' }), when: 'fit_zm' })),
    ...range(0.02, 0.98, 7).map((t) => ({ ...pipe(names.zm, range(0, 1, 6).map((k) => G.at(R(t), cols(k), L + 0.001)), t < 0.05 || t > 0.95 ? 0.0028 : 0.0012, { sides: 4, paint: 'steel' }), when: 'fit_zm' })),
    strip('zp', 0.0, 0.44, 0, 1, { role: 'strut', paint: 'steel' }), strip('zp', 0.60, 1.0, 0, 1, { role: 'strut', paint: 'steel' }), strip('zp', 0.44, 0.60, 0.62, 1, { role: 'strut', paint: 'steel' }),
    ...[0.06, 0.38, 0.66, 0.94].flatMap((t) => [0.1, 0.35, 0.6, 0.85].map((k) => ({ ...lathe(names.zp, G.at(R(t), cols(k), L), G.n(R(t), cols(k)), [[0, 0.0026], [0.0016, 0.002], [0.002, 0.0001]], { sides: 6, bright: 1, caps: false }), when: 'fit_zp', ...FINE }))),
    strip('zb', 0.80, 1.0, 0, 1, { role: 'window', tint: [122, 70, 42] }),
  ]);
}

// ── THE FILE ─────────────────────────────────────────────────────────────────
// The stock truck an edition starts from: its kingpin, cab back and box nose are what the trailers fit.
export function stockTruck(type) {
  const url = new URL('../../../content/vehicle_models/mesh_truck_' + type + '.json', import.meta.url);
  const doc = JSON.parse(readFileSync(url, 'utf8'));
  return { url, doc, base: doc.params, T: doc.params.truck };
}
// The surfaces every edition has, over its own paints. The lift pods, the frame and the trailer are the
// same materials whoever built the cab.
export const PAINTS = {
  frame: { rgb: [44, 47, 54], livery: 'fixed', mat: 'satin', tex: 'paint', note: 'rails, crossmembers, brackets' },
  steel: { rgb: [150, 156, 166], livery: 'fixed', mat: 'bare', tex: 'brushed', note: 'the fifth wheel, tanks and treads' },
  dark: { rgb: [20, 22, 25], livery: 'fixed', mat: 'matte', note: 'the inside of a hollow, a liner, a wiper' },
  rubber: { rgb: [26, 27, 30], livery: 'fixed', mat: 'rubber', tex: 'rubber', note: 'glazing seals and mud flaps' },
  pod: { rgb: [70, 75, 84], livery: 'fixed', mat: 'steel', tex: 'cast', note: 'the lift pod cases' },
  plate: { rgb: [226, 224, 214], livery: 'fixed', mat: 'satin', note: 'the number plate' },
  redline: { rgb: [186, 44, 38], livery: 'fixed', mat: 'satin', note: 'the emergency air line' },
  blueline: { rgb: [44, 84, 176], livery: 'fixed', mat: 'satin', note: 'the service air line' },
  pane: { rgb: [44, 62, 78], livery: 'fixed', mat: 'glass', note: 'glass you can see through: the renderer finds a pane by this name' },
  cabdark: { rgb: [34, 35, 40], livery: 'fixed', mat: 'matte', note: 'the cab through the glass: floor, wheel, seat bases' },
  cabtrim: { rgb: [92, 84, 76], livery: 'fixed', mat: 'matte', note: 'the cab through the glass: dash and lining' },
  cabseat: { rgb: [128, 88, 56], livery: 'fixed', mat: 'satin', tex: 'leather', note: 'the cab through the glass: seats and bunk' },
};
// Writes mesh_truck_<type>_2076.json and names it in the stock file's `variants`.
//   o.name, o.note, o.paints, o.tractor (parts), o.truck (what the truck block changes, in mesh units),
//   o.geom (the same for its geom), o.pods [[f, g, R], …] right-hand side, o.anchors (truck-fittings.mjs),
//   o.screen: { G, at: [r0, r1, c0, c1] }, o.halo: the height a halo plate sits at, o.script
export function writeEdition(type, o) {
  const { url, doc: BD, base, T } = stockTruck(type), L = T.geom, id = 'truck_' + type + '_2076';
  const t = base.parts.find((p) => p.name === 'trailer').parts, w = t[0].w;
  const S = { front: t[2].f[1], back: t[0].f[0], w, floor: t[0].z[0], roof: t[3].z[1], nose: t[2].w, pods: [] };
  const RP = 0.034, len = S.front - S.back, tf = S.back + 0.075, two = len > 0.5 ? 3 : 2;
  for (let i = 0; i < two; i++) S.pods.push([tf + i * 0.078, w - RP - 0.006, RP]);
  const row = ([f, g, r], tr) => [[r5(f), r5(-g), r, tr, 0.024], [r5(f), r5(g), r, tr, 0.024]];
  const A = { ...vintageAnchors(T, []), ...o.anchors };
  const SCREEN = ['fit_zm', 'fit_zp', 'fit_zb'], names = {};
  const all = truckFittingParts(A);
  for (const p of all) names[p.when.slice(4)] = p.name;
  const tidy = (v, k) => (typeof v === 'number' ? (k === 'tint' ? v : Math.round(v * 1e5) / 1e5 || 0) : Array.isArray(v) ? v.map((x) => tidy(x, k)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([kk, x]) => [kk, tidy(x, kk === 'tint' ? 'tint' : k)])) : v);
  const kit = all.filter((p) => p.when !== 'fit_hl' && !SCREEN.includes(p.when)).map((p) => tidy(p));
  const halos = o.pods.map(([f, g, R]) => lathe('Lifter Halos', [f, g, o.halo], [0, 0, 1], [[0, R * 1.02], [0, R * 1.14], [0.005, R * 1.14], [0.005, R * 1.02]], { sides: 20, glow: 1, when: 'fit_hl' }));
  const params = {
    name: o.name, note: o.note + ' Written by scripts/shapes/concepts/' + o.script + '; edit that, not this. Same channels as the stock file: trailer (+t), parked (~p), fit_<code> (^code), and cabin, the inside a see-through screen shows.',
    paints: { ...PAINTS, ...o.paints }, partIds: true,
    truck: { ...T, ...(o.truck || {}), stacks: A.stacks, geom: { ...L, ...(o.geom || {}) }, pods: [...o.pods.flatMap((p) => row(p, false)), ...S.pods.flatMap((p) => row(p, true))] },
    parts: [group('tractor', o.tractor), group('fittings', [...kit, screenKit(o.screen.G, o.screen.at, names), mirror('halos', halos)]), boxTrailer(S, o.trailer)],
  };
  const v = validateMesh(params, id);
  if (v.errors.length) { console.log('ERRORS', v.errors.slice(0, 12)); process.exit(1); }
  const out = formatMesh({ id, kind: 'mesh', params });
  writeFileSync(new URL('../../../content/vehicle_models/mesh_' + id + '.json', import.meta.url), out);
  if (base.variants?.['2076'] !== id) { BD.params = { ...base, variants: { ...(base.variants || {}), 2076: id } }; writeFileSync(url, formatMesh(BD)); }
  const F = compileMesh(params, { detail: 1 }).faces, N = (fn) => F.filter(fn).length;
  console.log(id + ':', F.length, 'faces near (' + N((f) => !f.when) + ' always, ' + N((f) => f.when === 'cabin') + ' inside the cab, ' + N((f) => f.when === 'trailer') + ' trailer),', compileMesh(params, { detail: 0 }).faces.length, 'far,', Math.round(out.length / 1024) + ' KB');
}

// ── LETTERING AND BEAMS ──────────────────────────────────────────────────────
// A line of the legend face on both flanks, reading the right way round on each (so never inside a mirror).
// `at` [f, H] is its middle, `g` the flank it lies on, `h` the letters' height as drawn.
export function sideLetters(name, str, [f, H], g, h, o = {}) {
  return [1, -1].map((s) => {
    const faces = [];
    legend({ plate: (pts) => faces.push({ role: 'body', sh: 0.9, p: pts.map(([a, b]) => [r5(f + s * a), r5(s * g), r5((H + b) / VS)]), cen: [r5(f), 0, r5(H / VS)], ...(o.paint ? { paint: o.paint } : {}), ...(o.glow ? { role: 'window', tint: ACCENT, pk: 'glow' } : {}) }) }, str, 0, 0, h, [255, 255, 255], 0, 0);
    return { kind: 'poly', name, faces, minDetail: 1 };
  });
}
// The same across the nose or the tail, facing `dir` 1 fore or -1 aft, at f, centred on g.
export function faceLetters(name, str, f, [g, H], h, dir = 1, o = {}) {
  const faces = [];
  legend({ plate: (pts) => faces.push({ role: 'body', sh: 0.86, p: pts.map(([a, b]) => [r5(typeof f === 'function' ? f(g - dir * a, H + b) : f), r5(g - dir * a), r5((H + b) / VS)]), cen: [r5((typeof f === 'function' ? f(g, H) : f) - dir * 0.03), r5(g), r5(H / VS)], ...(o.paint ? { paint: o.paint } : {}), ...(o.glow ? { role: 'window', tint: ACCENT, pk: 'glow' } : {}) }) }, str, 0, 0, h, [255, 255, 255], 0, 0);
  return { kind: 'poly', name, faces, minDetail: 1 };
}
// A beam across the truck: one closed profile in f-H swept over the stations `gs`, its corners swept back by `back(g)`.
export const beam = (name, prof, gs, back, o = {}) => skin(name, gs.map((g) => prof.map(([f, H]) => [f - back(g), g, H])), { closed: 1, from: [prof.reduce((a, p) => a + p[0] / prof.length, 0) - back(gs[0]), (gs[0] + gs[1]) / 2, prof.reduce((a, p) => a + p[1] / prof.length, 0)], ...o });
// Parts written for the right-hand side, moved to the left and nowhere else: a door off another truck, a missing wing.
export const port = (parts) => parts.flat(9).filter(Boolean).map((p) => {
  if (p.kind === 'group' || p.kind === 'mirror') return { ...p, parts: port(p.parts) };
  if (p.kind === 'box') return { ...p, g: r5(-(p.g || 0)) };
  if (p.kind !== 'skin') throw new Error('port: ' + p.kind);
  const q = { ...p, rows: p.rows.map((r) => r.map((v, i) => (i % 3 === 1 ? r5(-v) : v))) };
  if (q.flip) delete q.flip; else q.flip = 1;
  return q;
});
