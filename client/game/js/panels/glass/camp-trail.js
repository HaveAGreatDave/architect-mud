// WHAT'S ON THE GROUND ON THE WAY TO BLACKDAMP (docs/proposals/blackdamp.md; the table is client/shared/blackdamp-trail.js):
// boot prints going both ways, stones stood on edge where the wind fills them in, a cairn, and a cable pinned across the bad
// rock. There's no sign, so this is all there is to follow, and it's drawn only round somebody near enough to see it.
//
// `drawCampTrail(v, H)`, H from windshield.js in the window's frame: { group(recs), mark(p, alpha), seen(x, y) }. The solids
// are kept groups and the prints are marks on the ground; both are built on z = 0 and lifted by the ground under them.
import { TRAIL, DEPTH_BY_ROW, WALKERS, HURRY, SOFT, CAIRN, STONES, CABLE, PATHS, KNEE_STONE } from '../../../../shared/blackdamp-trail.js';
import { TILE_M } from '../../../../shared/world-scale.js';

const K = 1 / TILE_M, PRINTS_NEAR = 1.7, SOLIDS_NEAR = 9, LIFT = 0.0011;
const xs = [...TRAIL, ...PATHS.flat()].map((p) => p[0]), ys = [...TRAIL, ...PATHS.flat()].map((p) => p[1]);
const BOX = [Math.min(...xs) - SOLIDS_NEAR, Math.min(...ys) - SOLIDS_NEAR, Math.max(...xs) + SOLIDS_NEAR, Math.max(...ys) + SOLIDS_NEAR];
const roll = (i) => { const s = Math.sin(i * 91.7 + 3.1) * 24634.6345; return s - Math.floor(s); };

// ── The prints ──
// A run of points as a curve through all of them, sampled: { x, y, dx, dy, s } at every `step` metres or so
function curve(P) {
  const out = []; let s = 0, last = null;
  for (let i = 0; i + 1 < P.length; i++) {
    const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)];
    for (let k = 0; k < 24; k++) {
      const t = k / 24, u = [0, 1].map((j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t));
      if (last) s += Math.hypot(u[0] - last[0], u[1] - last[1]) * TILE_M;
      out.push({ x: u[0], y: u[1], s }); last = u;
    }
  }
  out.forEach((q, i) => { const n = out[Math.min(out.length - 1, i + 1)], p = out[Math.max(0, i - 1)], l = Math.hypot(n.x - p.x, n.y - p.y) || 1; q.dx = (n.x - p.x) / l; q.dy = (n.y - p.y) / l; });
  return out;
}
const isAt = (list, x, y) => list.some(([a, b]) => a === x && b === y);
let _prints = null;
/** Every print there is: { x, y, dx, dy (the way it points), r (a right boot), a, inside }. */
export function prints() {
  if (_prints) return _prints;
  const out = [];
  const walk = (C, w, seed, inside) => {
    const end = C[C.length - 1].s;
    let i = 0, n = 0;
    for (let s = 0.3 * roll(seed); s < end;) {
      while (i + 1 < C.length && C[i + 1].s < s) i++;
      const q = C[i], tx = Math.round(q.x), ty = Math.round(q.y), left = n % 2 === 0, bad = w.limp && left, k = seed * 997 + n;
      const a = w.deep * (inside ? 1 : DEPTH_BY_ROW[ty] ?? 1) * (0.75 + 0.35 * roll(k)) * (bad ? 0.6 : 1);
      const side = (w.off_M + (left ? -0.11 : 0.11) * w.way + (roll(k + 0.3) - 0.5) * 0.07) * K, turn = (roll(k + 0.6) - 0.5) * 0.22 + (left ? -0.12 : 0.12) * w.way + (bad ? -0.3 : 0);
      const dx = q.dx * w.way, dy = q.dy * w.way, c = Math.cos(turn), sn = Math.sin(turn);
      if (a > 0.03) out.push({ x: q.x - q.dy * side, y: q.y + q.dx * side, dx: dx * c - dy * sn, dy: dx * sn + dy * c, r: !left, a: Math.min(1, a), inside: !!inside });
      s += w.step_M * (HURRY.length && !inside && isAt(HURRY, tx, ty) ? 1.5 : 1) * (0.94 + 0.12 * roll(k + 0.8)) * (bad ? 0.75 : 1); n++;
    }
  };
  WALKERS.forEach((w, j) => walk(curve(TRAIL.slice(w.from)), w, j + 1, false));
  for (const [j, way] of [[0, 1], [1, -1]]) for (let n = 0; n < 3; n++) out.push({ x: SOFT[0] + (j ? -0.03 : 0.012) + (n % 2 ? 0.012 : 0), y: SOFT[1] + 0.05 + n * 0.042, dx: 0.05, dy: way, r: n % 2 === 1, a: 0.95, inside: false });
  PATHS.forEach((p, j) => { const C = curve(p); for (const w of WALKERS.slice(0, 2)) walk(C, { ...w, off_M: w.off_M * 0.7 }, 20 + j * 3 + (w.way > 0 ? 0 : 1), true); });
  return (_prints = out);
}

// ── The solids. Metres round a point, z up. ──
const STONE = [[58, 54, 53], [46, 44, 44], [70, 65, 61], [52, 48, 50]], WORN = [96, 90, 85], IRON = [70, 60, 54], RUST = [104, 66, 44], GREASE = [36, 34, 36], RAG = [[134, 60, 44], [150, 138, 112], [92, 96, 84]];
const shade = (n) => 0.62 + 0.26 * Math.max(0, n[2]) + 0.12 * Math.max(0, n[0] * 0.5 + n[1] * 0.4);
function builder() {
  const out = [];
  const face = (p, c) => {
    const u = [0, 1, 2].map((i) => p[1][i] - p[0][i]), w = [0, 1, 2].map((i) => p[p.length - 1][i] - p[0][i]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n) || 1;
    out.push({ p, c, n: n.map((q) => q / l) });
  };
  // a lathe with uneven corners: rows [radius, height], `n` round, from the foot up
  const lump = (x, y, z, rows, n, c, seed, squash = 1) => {
    const ring = rows.map(([r, h], j) => Array.from({ length: n }, (_, i) => { const a = (i + roll(seed + i) * 0.5) / n * Math.PI * 2 + seed, q = r * (0.86 + 0.28 * roll(seed + 9 + i + j * 0.1)); return [x + Math.cos(a) * q, y + Math.sin(a) * q * squash, z + h + (roll(seed + 30 + i + j) - 0.5) * 0.02]; }));
    for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i < n; i++) { const k = (i + 1) % n; face([ring[j][i], ring[j][k], ring[j + 1][k], ring[j + 1][i]], c); }
    face(ring[rows.length - 1], c);
  };
  // a round bar from a to b
  const bar = (a, b, r, c, n = 6) => {
    const d = [0, 1, 2].map((i) => b[i] - a[i]), l = Math.hypot(...d) || 1, w = d.map((q) => q / l), up = Math.abs(w[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
    let u = [up[1] * w[2] - up[2] * w[1], up[2] * w[0] - up[0] * w[2], up[0] * w[1] - up[1] * w[0]]; const m = Math.hypot(...u); u = u.map((q) => q / m);
    const v = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]];
    const at = (o, i) => { const t = i / n * Math.PI * 2; return [0, 1, 2].map((k) => o[k] + (u[k] * Math.cos(t) + v[k] * Math.sin(t)) * r); };
    for (let i = 0; i < n; i++) face([at(a, i), at(a, i + 1), at(b, i + 1), at(b, i)], c);
    face(Array.from({ length: n }, (_, i) => at(b, i)), c);
  };
  return { out, face, lump, bar };
}
const stoneRows = (r, h) => [[r * 0.84, 0], [r, h * 0.34], [r * 0.94, h * 0.72], [r * 0.68, h]];
function cairn(B) {
  let id = 0;
  for (const [ring, n, z, r, h] of [[0.52, 7, 0, 0.27, 0.24], [0.4, 6, 0.2, 0.24, 0.21], [0.29, 5, 0.38, 0.22, 0.19], [0.18, 4, 0.54, 0.2, 0.17], [0.1, 3, 0.68, 0.17, 0.15], [0, 1, 0.8, 0.2, 0.13]])
    for (let i = 0; i < n; i++, id++) { const a = (i + roll(id + 60) * 0.4) / n * Math.PI * 2 + z * 5; B.lump(Math.cos(a) * ring, Math.sin(a) * ring, z, stoneRows(r * (0.85 + 0.3 * roll(id)), h), 7, STONE[id % 4], id * 3.7 + 1, 0.86); }
  B.lump(0.01, 0, 0.92, [[0.12, 0], [0.16, 0.05], [0.13, 0.1], [0.06, 0.13]], 10, WORN, 5.5);        // the one people touch
  for (let i = 0; i < 6; i++) { const a = i * 1.1 + 0.4, q = 0.85 + 0.5 * roll(i + 200); B.lump(Math.cos(a) * q, Math.sin(a) * q, -0.02, stoneRows(0.1 + 0.1 * roll(i + 210), 0.12), 6, STONE[i % 4], 90 + i); }
}
function standing(B, i) {
  const w = 0.2 + 0.05 * roll(i + 5), h = 0.42 + 0.14 * roll(i + 8), t = 0.055, l = (roll(i + 2) - 0.5) * 0.16, c = STONE[i % 4], a = (roll(i + 4) - 0.5) * 0.8, C = Math.cos(a), S = Math.sin(a);
  const P = (x, y, z) => [x * C - y * S + l * z, x * S + y * C, z], f = [[-w, -0.05], [w, -0.05], [w * 0.9, h * 0.7], [w * 0.35, h], [-w * 0.7, h * 0.86]];
  B.face(f.map(([x, z]) => P(x, t, z)).reverse(), c); B.face(f.map(([x, z]) => P(x, -t, z)), c);
  for (let k = 0; k < f.length; k++) { const p = f[k], q = f[(k + 1) % f.length]; B.face([P(q[0], -t, q[1]), P(p[0], -t, p[1]), P(p[0], t, p[1]), P(q[0], t, q[1])].reverse(), STONE[(i + 1) % 4]); }
  B.lump(0.18, 0.12, -0.03, stoneRows(0.13, 0.1), 6, STONE[(i + 2) % 4], i + 40); B.lump(-0.2, -0.1, -0.03, stoneRows(0.11, 0.09), 6, STONE[(i + 3) % 4], i + 50);   // what holds it up
}
function cable(B) {
  const n = CABLE.pins, L = (CABLE.y1 - CABLE.y0) * TILE_M, at = (i) => [(roll(i + 300) - 0.5) * 0.5, i / (n - 1) * L, CABLE.h_M * (0.93 + 0.14 * roll(i + 310))];
  for (let i = 0; i < n; i++) {
    const [x, y, z] = at(i), axle = i === CABLE.axle, tip = [x + (roll(i + 320) - 0.5) * 0.12, y + (roll(i + 330) - 0.5) * 0.12, z];
    B.bar([x, y, -0.06], [tip[0], tip[1], z + 0.05], axle ? 0.05 : 0.017, axle ? RUST : IRON, axle ? 10 : 6); B.lump(x, y, -0.02, [[0.09, 0], [0.07, 0.05]], 7, STONE[i % 4], i + 70);
    if (axle) { B.bar([tip[0], tip[1], z + 0.02], [tip[0], tip[1], z + 0.06], 0.16, RUST, 12); for (let k = 0; k < 6; k++) { const a = k / 6 * 6.283; B.bar([tip[0] + Math.cos(a) * 0.11, tip[1] + Math.sin(a) * 0.11, z + 0.06], [tip[0] + Math.cos(a) * 0.11, tip[1] + Math.sin(a) * 0.11, z + 0.11], 0.014, IRON, 6); } }
    B.bar([tip[0] - 0.03, tip[1], z - 0.03], [tip[0] + 0.03, tip[1], z - 0.03], 0.034, IRON, 8);   // the eye it runs through
    if (i + 1 < n) { const q = at(i + 1), N = 6, on = (t) => [x + (q[0] - x) * t, y + (q[1] - y) * t, z + (q[2] - z) * t - 0.03 - 0.36 * t * (1 - t)]; for (let k = 0; k < N; k++) B.bar(on(k / N), on((k + 1) / N), 0.0095, GREASE, 5); }
    if (CABLE.rags.includes(i)) for (const s of [-1, 1]) { const c = RAG[i % 3], y1 = y + 0.6, z1 = z - 0.1; B.face([[x + s * 0.012, y1 - 0.04, z1], [x + s * 0.012, y1 + 0.04, z1], [x + s * 0.05, y1 + 0.09, z1 - 0.22], [x + s * 0.03, y1 + 0.02, z1 - 0.3], [x + s * 0.05, y1 - 0.06, z1 - 0.2]][s > 0 ? 'slice' : 'reverse'](), c); }
  }
  const e = at(n - 1); for (let k = 0; k < 10; k++) { const a = k / 10 * 6.283, b = (k + 1) / 10 * 6.283, y = e[1] + 0.9; B.bar([Math.cos(a) * 0.08, y, 0.1 + Math.sin(a) * 0.08], [Math.cos(b) * 0.08, y, 0.1 + Math.sin(b) * 0.08], 0.014, IRON, 5); }
  B.bar(e, [0, e[1] + 0.9, 0.18], 0.0095, GREASE, 5);
}
function kneeStone(B) { B.lump(0, 0, -0.01, [[0.42, 0], [0.45, 0.03], [0.41, 0.07]], 9, STONE[2], 12.3, 0.72); }

const PIECES = [
  { x: CAIRN.x, y: CAIRN.y, make: cairn },
  ...STONES.map(([x, y], i) => ({ x, y, make: (B) => standing(B, i + 1) })),
  { x: CABLE.x, y: CABLE.y0, my: (CABLE.y0 + CABLE.y1) / 2, make: cable },
  { x: KNEE_STONE.x, y: KNEE_STONE.y, make: kneeStone, inside: true },
];
const _kept = new Map();
function recsOf(q, i, mc) {
  const key = `${mc.x},${mc.y}`, had = _kept.get(i);
  if (had && had.key === key) return had.recs;
  if (!q.faces) { const B = builder(); q.make(B); q.faces = B.out; }
  const x = q.x - mc.x, y = q.y - mc.y, recs = q.faces.map((f) => ({ p: f.p.map((p) => [x + p[0] * K, y + p[1] * K, p[2] * K]), rgb: f.c.map((s) => s * shade(f.n)), a: 1, n: f.n, amb: true }));
  _kept.set(i, { key, recs });
  return recs;
}
/** A boot's print, toe up, for windshield.js to make its picture of: the sole's bars and the heel. */
export function paintPrint(g, w, h) {
  const oval = (cx, cy, rx, ry, a) => { g.fillStyle = `rgba(24,21,19,${a})`; g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.fill(); };
  oval(w * 0.5, h * 0.32, w * 0.4, h * 0.27, 0.62); oval(w * 0.48, h * 0.55, w * 0.27, h * 0.16, 0.42); oval(w * 0.5, h * 0.82, w * 0.31, h * 0.14, 0.72);
  g.fillStyle = 'rgba(24,21,19,0.5)'; for (let i = 0; i < 6; i++) g.fillRect(w * 0.2, h * (0.13 + i * 0.07), w * 0.6, h * 0.026);
  g.fillStyle = 'rgba(190,180,168,0.32)'; g.beginPath(); g.ellipse(w * 0.5, h * 0.045, w * 0.3, h * 0.022, 0, 0, Math.PI * 2); g.fill();   // the ash the toe pushed up
}

export function drawCampTrail(v, H) {
  if (!v?.mapCenter) return;
  const mc = v.mapCenter, ex = mc.x + (v.mapOffset?.x || 0) + (v.freeCam?.x || 0), ey = mc.y + (v.mapOffset?.y || 0) + (v.freeCam?.y || 0);
  if (ex < BOX[0] || ey < BOX[1] || ex > BOX[2] || ey > BOX[3]) return;
  const seen = H.seen(ex, ey);
  PIECES.forEach((q, i) => { if ((!q.inside || seen) && Math.hypot(q.x - ex, (q.my ?? q.y) - ey) < SOLIDS_NEAR) H.group(recsOf(q, i, mc)); });
  if (!H.mark || (H.eyeH ?? 0) > 1) return;
  for (const q of prints()) {
    const ux = q.x - ex, uy = q.y - ey, d = Math.abs(ux) + Math.abs(uy) > PRINTS_NEAR * 1.42 ? 9 : Math.hypot(ux, uy);
    if (d > PRINTS_NEAR || (q.inside && !seen)) continue;
    const L = 0.155 * K, W = (q.r ? 0.056 : -0.056) * K, x = q.x - mc.x, y = q.y - mc.y, P = (f, s) => [x + q.dx * f * L - q.dy * s * W, y + q.dy * f * L + q.dx * s * W, LIFT];
    H.mark([P(1, -1), P(1, 1), P(-1, 1), P(-1, -1)], q.a * Math.min(1, (PRINTS_NEAR - d) / 0.6));
  }
}
