// THE CARVING OF A MOUNTAIN RANGE, worked out at bake time (docs/systems-wildlands-ground.md, "The Cinder Range").
//
// A range's `spine` in content/map/wildlands.json says where its crest runs and how high and how wide it is. That on its
// own is a draped sheet. Here the ground is raised along the spine a little at a time while water runs off it: streams cut
// down, side valleys cut back between them until they meet at a sharp ridge, faces too steep to stand come down, and what
// was cut is dropped again where a valley opens out. bake-wildlands.mjs ships the heights and wildlands.js reads them.
//
// ⚠ IT NEVER GROWS. The carved range stands only where the uncarved one does (rangeShape), which is what the highways
// are kept clear of, so carving can't put a mountain on a road.
// ⚠ ONLY + - * / AND sqrt in the loop. One bit's difference in pow or sin between two V8s would send a stream down the
// other side of a ridge, and the bake's --check would call a fresh field stale.
import { hnoise2 } from '../../client/shared/landform.js';

export const CARVE_STEP = 0.8;   // tiles a cell: buildRange's own grid (gl/volcano.js), so the mesh stands on the cells
const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const ss = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// `outline(x, y)` is above 0 where the range may stand. Heights come back in bands.
export function carveRange(l, outline, opts = {}) {
  const o = { iterations: 220, cut: 0.10, drop: 0.55, stand: 2.7, creep: 0.025, rough: 14, toe: 10, ...l.carve, ...opts };
  const B = l.box, S = CARVE_STEP, w = Math.ceil((B.x1 - B.x0) / S) + 1, h = Math.ceil((B.y1 - B.y0) / S) + 1, n = w * h;
  const on = new Uint8Array(n), U = new Float64Array(n), want = new Float64Array(n), along = new Float64Array(n), hard = new Float64Array(n);
  const total = l.segs.reduce((s, g) => s + g.L, 0);
  // A cell stands only if all its neighbours are inside the outline too, so a read between cells never reaches past it.
  const inside = new Uint8Array(n);
  for (let k = 0; k < n; k++) inside[k] = outline(B.x0 + (k % w) * S, B.y0 + ((k / w) | 0) * S) > 0 ? 1 : 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i, x = B.x0 + i * S, y = B.y0 + j * S;
    if (i === 0 || j === 0 || i === w - 1 || j === h - 1 || !inside[k] || NB.some(([a, b]) => !inside[k + a + b * w])) continue;
    on[k] = 1;
    // The nearest crest, bent a little so it isn't a run of straight lines.
    const px = x + (hnoise2(x * 0.06 + 3.1, y * 0.06) - 0.5) * 11, py = y + (hnoise2(x * 0.06, y * 0.06 - 6.7) - 0.5) * 11;
    let best = 0;
    for (const g of l.segs) {
      const rx = px - g.ax, ry = py - g.ay, t = clamp((rx * g.ux + ry * g.uy) / g.L, 0, 1), ox = rx - g.ux * g.L * t, oy = ry - g.uy * g.L * t;
      const u = Math.sqrt(ox * ox + oy * oy) / (g.aw + g.dw * t), H = g.ah + g.dh * t, v = H * Math.max(0.12, 1 - u);
      if (v > best) { best = v; want[k] = H; along[k] = g.s0 + g.L * t; U[k] = H * (0.35 + 0.65 * ss(1.05, 0.15, u)); }
    }
    // Some of the rock is harder: the streams go round it and it's left as buttresses.
    hard[k] = 0.55 + 0.9 * hnoise2(x * 0.11 + 20.3, y * 0.11 - 4.4) + 0.5 * hnoise2(x * 0.31 - 8.8, y * 0.31 + 13.7);
    U[k] *= 0.8 + 0.4 * hnoise2(x * 0.045 - 31, y * 0.045 + 12);
  }
  // How far in from the foot a cell is, in tiles. A sliver too narrow to be a mountain is left out: it stood as a spike.
  const inFrom = (out) => {
    const d = new Float64Array(n).fill(1e9), at = (k, q, c) => { if (d[q] + c * S < d[k]) d[k] = d[q] + c * S; };
    for (let k = 0; k < n; k++) if (out(k)) d[k] = 0;
    for (let k = w + 1; k < n - w - 1; k++) { at(k, k - 1, 1); at(k, k - w, 1); at(k, k - w - 1, Math.SQRT2); at(k, k - w + 1, Math.SQRT2); }
    for (let k = n - w - 2; k > w; k--) { at(k, k + 1, 1); at(k, k + w, 1); at(k, k + w + 1, Math.SQRT2); at(k, k + w - 1, Math.SQRT2); }
    return d;
  };
  const thick = inFrom((k) => !on[k]), core = inFrom((k) => thick[k] > 2.6);
  for (let k = 0; k < n; k++) if (core[k] > 2.8) on[k] = 0;
  const foot = inFrom((k) => !on[k]);
  const z = new Float64Array(n), key = new Float64Array(n), rec = new Int32Array(n), ord = new Int32Array(n), dist = new Float64Array(n);
  const A = new Float64Array(n), Q = new Float64Array(n), cut = new Float64Array(n), tmp = new Float64Array(n), seen = new Uint8Array(n);
  for (let k = 0; k < n; k++) if (on[k]) z[k] = 0.4 + o.rough * hnoise2((k % w) * 0.085 + 71, ((k / w) | 0) * 0.085 + 9) + 2.2 * hnoise2((k % w) * 0.37, ((k / w) | 0) * 0.37 + 5) + 1.3 * hnoise2((k % w) * 0.91 + 7, ((k / w) | 0) * 0.91);

  // Everything drains to the foot: a flood in from the edge gives each cell a way out and `ord` the order to solve in.
  const heap = new Int32Array(n + 1); let size = 0, nOrd = 0;
  const less = (a, b) => key[a] < key[b] || (key[a] === key[b] && a < b);
  const push = (v) => { let i = size++; while (i > 0) { const p = (i - 1) >> 1; if (!less(v, heap[p])) break; heap[i] = heap[p]; i = p; } heap[i] = v; };
  const pop = () => {
    const v = heap[0], last = heap[--size]; let i = 0;
    for (;;) { let c = 2 * i + 1; if (c >= size) break; if (c + 1 < size && less(heap[c + 1], heap[c])) c++; if (!less(heap[c], last)) break; heap[i] = heap[c]; i = c; }
    heap[i] = last; return v;
  };
  const edge = [];
  for (let k = 0; k < n; k++) if (!on[k]) { const x = k % w, y = (k / w) | 0; if (NB.some(([a, b]) => x + a >= 0 && y + b >= 0 && x + a < w && y + b < h && on[(y + b) * w + x + a])) edge.push(k); }
  function drain() {
    seen.fill(0); nOrd = 0; size = 0;
    for (const k of edge) { key[k] = 0; seen[k] = 1; rec[k] = k; push(k); }
    while (size) {
      const c = pop(); if (on[c]) ord[nOrd++] = c;
      const x = c % w, y = (c / w) | 0;
      for (const [a, b] of NB) { const q = (y + b) * w + x + a; if (x + a < 0 || y + b < 0 || x + a >= w || y + b >= h || seen[q] || !on[q]) continue; seen[q] = 1; if (z[q] <= key[c]) z[q] = key[c] + 1e-4; key[q] = z[q]; push(q); }
    }
    // The way down is the steepest, not whoever the flood came in by.
    for (let q = 0; q < nOrd; q++) {
      const c = ord[q], x = c % w, y = (c / w) | 0; let s = -1;
      for (const [a, b, d] of NB) { const m = (y + b) * w + x + a, g = (z[c] - z[m]) / d; if (g > s) { s = g; rec[c] = m; dist[c] = d; } }
    }
    for (let k = 0; k < n; k++) A[k] = on[k] ? 1 : 0;
    for (let q = nOrd - 1; q >= 0; q--) A[rec[ord[q]]] += A[ord[q]];
  }
  const LIFT = l.peakTiers / o.iterations * 2.4;
  for (let it = 0; it < o.iterations; it++) {
    drain();
    // What was cut last time round, carried down and dropped where the water is wide and slow.
    Q.fill(0); for (let q = nOrd - 1; q >= 0; q--) { const c = ord[q]; Q[c] += cut[c]; Q[rec[c]] += Q[c]; }
    for (let q = 0; q < nOrd; q++) {
      const c = ord[q], r = rec[c], F = o.cut * Math.sqrt(A[c]) / (hard[c] * dist[c]), up = z[c] + U[c] * LIFT + o.drop * Math.max(0, Q[c] - cut[c]) / A[c];
      const nz = up > z[r] ? (up + F * z[r]) / (1 + F) : up;
      cut[c] = Math.max(0, up - nz); z[c] = nz;
    }
    // A face too steep to stand comes down onto what's under it. Twice, so it runs.
    for (let p = 0; p < 2; p++) {
      for (let q = nOrd - 1; q >= 0; q--) {
        const c = ord[q], r = rec[c], lim = o.stand * (0.75 + 0.35 * hard[c]) * dist[c], over = z[c] - z[r] - lim;
        if (over > 0) { z[c] -= over * 0.5; if (on[r]) z[r] += over * 0.12; }
      }
    }
    if (o.creep > 0) {
      for (let q = 0; q < nOrd; q++) { const c = ord[q]; tmp[c] = z[c] + o.creep * (z[c - 1] + z[c + 1] + z[c - w] + z[c + w] - 4 * z[c]); }
      for (let q = 0; q < nOrd; q++) z[ord[q]] = tmp[ord[q]];
    }
  }
  drain();
  // Brought to the heights the spine asks for: the tallest ground near each stretch of crest, against what it should be.
  const NS = Math.ceil(total / 6) + 1, top = new Float64Array(NS), ask = new Float64Array(NS);
  for (let k = 0; k < n; k++) if (on[k]) { const s = Math.round(along[k] / 6); if (z[k] > top[s]) top[s] = z[k]; ask[s] = Math.max(ask[s], want[k] * l.peakTiers); }
  const gain = top.map((t, s) => (t > 0 ? ask[s] / t : 1)), soft = gain.map((_, s) => { let a = 0, m = 0; for (let q = -3; q <= 3; q++) { const g = gain[clamp(s + q, 0, NS - 1)], e = 4 - Math.abs(q); a += g * e; m += e; } return a / m; });
  // …and eased across the ground too: at a bend two stretches of crest lie side by side, and their gains would meet in a step.
  let G = new Float64Array(n).fill(-1);
  for (let k = 0; k < n; k++) if (on[k]) { const f = along[k] / 6, s = Math.floor(f), t = f - s; G[k] = soft[Math.min(s, NS - 1)] * (1 - t) + soft[Math.min(s + 1, NS - 1)] * t; }
  const R = 8;
  for (let p = 0; p < 4; p++) {
    const step = p % 2 ? w : 1, G2 = new Float64Array(n).fill(-1);
    for (let k = 0; k < n; k++) if (on[k]) { let a = 0, m = 0; for (let q = -R; q <= R; q++) { const c = k + q * step; if (c >= 0 && c < n && on[c]) { a += G[c]; m++; } } G2[k] = a / m; }
    G = G2;
  }
  // The toe eases out onto the plain, where the streams have dropped what they cut, instead of ending in a step.
  for (let k = 0; k < n; k++) if (on[k]) { const u = Math.min(1, foot[k] / o.toe); z[k] = Math.min(l.peakTiers, z[k] * G[k] * u * (1.6 - 0.6 * u)); }
  return { x0: B.x0, y0: B.y0, step: S, w, h, z, on };
}

// ── PACKED ──
// A 1/`q` of a band a step. Each cell is stored as its miss from the gradient predictor (left + up - upleft), as the
// relief's planes are, in a high and a low byte.
export function packCarve(c, q = 32) {
  const n = c.w * c.h, v = new Uint16Array(n), hi = new Uint8Array(n), lo = new Uint8Array(n);
  for (let k = 0; k < n; k++) v[k] = c.on[k] ? Math.max(1, Math.min(65535, Math.round(c.z[k] * q))) : 0;
  for (let k = 0; k < n; k++) {
    const x = k % c.w, l = x ? v[k - 1] : 0, u = k >= c.w ? v[k - c.w] : 0, ul = x && k >= c.w ? v[k - c.w - 1] : 0, r = (v[k] - (l + u - ul)) & 0xffff;
    hi[k] = r >> 8; lo[k] = r & 255;
  }
  const b64 = (a) => Buffer.from(a).toString('base64');
  return { x0: c.x0, y0: c.y0, step: c.step, w: c.w, h: c.h, q, hi: b64(hi), lo: b64(lo) };
}
