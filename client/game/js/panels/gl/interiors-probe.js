// A ROOM'S CHROME AND MIRRORS, WALKED IN GLASS (docs/proposals/one-world-interiors.md). The Room Stage's probe and
// mirror (gl/room-renderer.js measureProbe, measureMirrors, mirrorInView, mirrorMatrices) for gl/interiors.js: where the
// probe stands and the box it's projected on, every flat run of mirror, the one most in view, and the reflection.
// All in the room's own frame (metres, y up), read off the batches once when the room is uploaded. Pure: no GL.
import { STRIDE } from './ballpark-mesh.js';
import { multiply } from './core/mat4.js';

const MAT = 11;   // a vertex's material, in ballpark-mesh.js's layout

// where the probe stands and the box it's projected on, or null with no chrome (45) and no polish (49) in the room.
// gl/room-renderer.js measureProbe's sums: polish puts it in the middle of the trophy, chrome towards the room's middle.
// `ends`: two opposite corners of the room, for batches that don't reach its walls.
export function measureProbe(batches, ends = []) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], cs = [0, 0, 0], ps = [0, 0, 0];
  let nc = 0, np = 0;
  for (const e of ends) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], e[k]); hi[k] = Math.max(hi[k], e[k]); }
  for (const b of batches) {
    const d = b.data;
    for (let i = 0; i < b.n; i++) {
      const o = i * STRIDE;
      for (let k = 0; k < 3; k++) { const x = d[o + k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
      if (d[o + MAT] === 45) { cs[0] += d[o]; cs[1] += d[o + 1]; cs[2] += d[o + 2]; nc++; }
      else if (d[o + MAT] === 49) { ps[0] += d[o]; ps[1] += d[o + 1]; ps[2] += d[o + 2]; np++; }
    }
  }
  const box = (p) => ({ p, min: [Math.max(lo[0], p[0] - 6) - 0.01, -0.01, Math.max(lo[2], p[2] - 6) - 0.01],
    max: [Math.min(hi[0], p[0] + 6) + 0.01, Math.min(hi[1], 4) + 0.01, Math.min(hi[2], p[2] + 6) + 0.01] });
  if (np) return box(ps.map((x) => x / np));
  if (!nc) return null;
  const c = cs.map((x) => x / nc), mid = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2);
  return box([c[0] + (mid[0] - c[0]) * 0.4, Math.max(1.1, Math.min(1.7, c[1])), c[2] + (mid[2] - c[2]) * 0.4]);
}

// every flat run of mirror (material 48), one entry a plane: { n, d, lo, hi }
export function measureMirrors(batches) {
  const groups = new Map();
  for (const b of batches) {
    const d = b.data;
    for (let i = 0; i < b.n; i++) {
      const o = i * STRIDE;
      if (d[o + MAT] !== 48) continue;
      const l = Math.hypot(d[o + 3], d[o + 4], d[o + 5]) || 1, n = [d[o + 3] / l, d[o + 4] / l, d[o + 5] / l];
      const p = [d[o], d[o + 1], d[o + 2]], dd = n[0] * p[0] + n[1] * p[1] + n[2] * p[2];
      const key = n.map((x) => Math.round(x * 40)).join(',') + '|' + Math.round(dd * 50);
      let g = groups.get(key);
      if (!g) groups.set(key, g = { n, sum: 0, cnt: 0, lo: [...p], hi: [...p] });
      g.sum += dd; g.cnt++;
      for (let k = 0; k < 3; k++) { g.lo[k] = Math.min(g.lo[k], p[k]); g.hi[k] = Math.max(g.hi[k], p[k]); }
    }
  }
  return [...groups.values()].slice(0, 12).map((g) => ({ n: g.n, d: g.sum / g.cnt, lo: g.lo, hi: g.hi }));
}

// the six faces of the cube: where each looks and its up (the cube map's own convention), and one face's matrix from `e`
const FACES = [[[1, 0, 0], [0, -1, 0]], [[-1, 0, 0], [0, -1, 0]], [[0, 1, 0], [0, 0, 1]], [[0, -1, 0], [0, 0, -1]], [[0, 0, 1], [0, -1, 0]], [[0, 0, -1], [0, -1, 0]]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const NEAR = 0.05, FAR = 40;
const PROJ = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, (FAR + NEAR) / (NEAR - FAR), -1, 0, 0, (2 * FAR * NEAR) / (NEAR - FAR), 0];
export function faceVP(e, i, out = new Float32Array(16)) {
  const [f, up] = FACES[i], r = norm(cross(f, up)), u = cross(r, f);
  const view = [r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -dot(r, e), -dot(u, e), dot(f, e), 1];
  return multiply(PROJ, view, out);
}

// the reflection in the plane n.p = d, as a matrix (room frame to room frame)
export function reflectM(n, d) {
  return new Float32Array([1 - 2 * n[0] * n[0], -2 * n[0] * n[1], -2 * n[0] * n[2], 0, -2 * n[0] * n[1], 1 - 2 * n[1] * n[1], -2 * n[1] * n[2], 0,
    -2 * n[0] * n[2], -2 * n[1] * n[2], 1 - 2 * n[2] * n[2], 0, 2 * d * n[0], 2 * d * n[1], 2 * d * n[2], 1]);
}

// the mirror most of the picture is in, or null: in front of the eye (room frame), within `reach` metres, on the screen
// through `vp` (room frame to clip). gl/room-renderer.js mirrorInView, its box's corners and the edges that cross behind you.
const CS = new Float64Array(24);
export function mirrorInView(mirrors, eye, vp, reach = 9) {
  let best = null, most = 0.002;
  for (const m of mirrors || []) {
    const side = dot(m.n, eye) - m.d;
    if (side < 0.03 || side > reach) continue;
    let x0 = 1, x1 = -1, y0 = 1, y1 = -1, any = false;
    for (let i = 0; i < 8; i++) {
      const px = (i & 1 ? m.hi : m.lo)[0], py = (i & 2 ? m.hi : m.lo)[1], pz = (i & 4 ? m.hi : m.lo)[2];
      CS[i * 3] = vp[0] * px + vp[4] * py + vp[8] * pz + vp[12];
      CS[i * 3 + 1] = vp[1] * px + vp[5] * py + vp[9] * pz + vp[13];
      CS[i * 3 + 2] = vp[3] * px + vp[7] * py + vp[11] * pz + vp[15];
    }
    const put = (cx, cy, cw) => { const X = cx / cw, Y = cy / cw; x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); any = true; };
    for (let i = 0; i < 8; i++) {
      const a = i * 3;
      if (CS[a + 2] > 1e-3) put(CS[a], CS[a + 1], CS[a + 2]);
      for (let b = 1; b <= 4; b <<= 1) {
        const j = i | b;
        if (j === i) continue;
        const c = j * 3;
        if ((CS[a + 2] > 1e-3) === (CS[c + 2] > 1e-3)) continue;
        const t = (1e-3 - CS[a + 2]) / (CS[c + 2] - CS[a + 2]);
        put(CS[a] + (CS[c] - CS[a]) * t, CS[a + 1] + (CS[c + 1] - CS[a + 1]) * t, 1e-3);
      }
    }
    if (!any) continue;
    const a = Math.max(0, Math.min(x1, 1) - Math.max(x0, -1)) * Math.max(0, Math.min(y1, 1) - Math.max(y0, -1)) / 4;
    if (a > most) { most = a; best = m; }
  }
  return best;
}
