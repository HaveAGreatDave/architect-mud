// GLASS · WHAT FURNITURE TURNS INTO (docs/proposals/altered-states.md "The furniture"): the things a piece can go down
// into the floor and come back up as while you're on something. Pure: a batch in the room's own metres, no GL. Which one,
// where and when is panels/room-warp.js, and gl/warp-glsl.js brings it up out of the floor and moves it about.
//
// Three sorts: an object of ours (ODDMENTS, built here), a form ROOM already knows (ROOM_FORMS: a piano, a bath, a fruit
// machine), and another piece of the same room, which costs nothing to write and is the most unsettling of the three.
//
// To add one: a row in ODDMENTS with its size in metres [w, h, d] and a function drawing it stood on the floor, facing +z,
// then its name in a pool in room-warp.js. scripts/shapes/altered-smoke.mjs builds every one.
import { roomKit } from './room-kit.js';
import { MAT, createBatch, STRIDE } from './ballpark-mesh.js';
import { facing } from '../../../../shared/room-layout.js';
import { pieceBatch, GLOW } from './room-mesh.js';

const { GLOSS, SATIN, METAL, MATTE, CLOTH, LEATHER } = MAT, PI = Math.PI;
const sin = Math.sin, cos = Math.cos;

// The drawing kit: smooth-shaded balls, tubes and turned pieces, and boxes at any angle, in the piece's frame at size `s`.
function pen(K, F, s) {
  const P = (p) => F.P(p[0] * s, p[1] * s, p[2] * s), N = (n) => { const l = Math.hypot(...n) || 1; return F.N(n[0] / l, n[1] / l, n[2] / l); };
  const quad = (ps, ns, hex, k, surf) => K.quad(K.solid, ps.map(P), ns.map(N), K.C(hex, k), surf, null, k >= 1.25, true);
  // a surface off f(i, j) -> [point, normal], nu by nv
  const skin = (nu, nv, f, hex, k = 1, surf = SATIN) => {
    const g = [];
    for (let j = 0; j <= nv; j++) { const row = []; for (let i = 0; i <= nu; i++) row.push(f(i / nu, j / nv)); g.push(row); }
    const c = typeof hex === 'function' ? hex : () => hex;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const q = [g[j][i], g[j][i + 1], g[j + 1][i + 1], g[j + 1][i]];
      quad(q.map((x) => x[0]), q.map((x) => x[1]), c((i + 0.5) / nu, (j + 0.5) / nv), k, surf);
    }
  };
  const ball = (c, r, hex, k = 1, surf = SATIN, n = 14) => {
    const [a, b, d] = typeof r === 'number' ? [r, r, r] : r;
    skin(n, Math.max(6, n >> 1), (u, v) => { const t = u * PI * 2, e = (v - 0.5) * PI, x = cos(e) * cos(t), y = sin(e), z = cos(e) * sin(t); return [[c[0] + x * a, c[1] + y * b, c[2] + z * d], [x / a, y / b, z / d]]; }, hex, k, surf);
  };
  // a tube along points (smoothed), its radius given at each
  const tube = (pts, rs, hex, k = 1, surf = SATIN, n = 9, seg = 5) => {
    const M = (pts.length - 1) * seg, at = (t) => {
      const x = Math.min(pts.length - 1.0001, t * (pts.length - 1)), i = Math.floor(x), f = x - i, g = (j) => pts[Math.max(0, Math.min(pts.length - 1, j))];
      const [a, b, c, d] = [g(i - 1), g(i), g(i + 1), g(i + 2)];
      return [0, 1, 2].map((q) => 0.5 * (2 * b[q] + (c[q] - a[q]) * f + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * f * f + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * f * f * f));
    }, rad = (t) => { const x = Math.min(rs.length - 1.0001, t * (rs.length - 1)), i = Math.floor(x); return rs[i] + (rs[i + 1] - rs[i]) * (x - i); };
    let up = null;
    const rings = [];
    for (let j = 0; j <= M; j++) {
      const t = j / M, p = at(t), q = at(Math.min(1, t + 1e-3)), o = at(Math.max(0, t - 1e-3)), d = [q[0] - o[0], q[1] - o[1], q[2] - o[2]], l = Math.hypot(...d) || 1, w = d.map((x) => x / l);
      if (!up) up = Math.abs(w[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const h = up[0] * w[0] + up[1] * w[1] + up[2] * w[2]; let a = up.map((x, i) => x - w[i] * h); const al = Math.hypot(...a) || 1; a = a.map((x) => x / al); up = a;
      const b = [w[1] * a[2] - w[2] * a[1], w[2] * a[0] - w[0] * a[2], w[0] * a[1] - w[1] * a[0]];
      rings.push({ p, a, b, r: rad(t) });
    }
    skin(n, M, (u, v) => { const g = rings[Math.round(v * M)], t = -u * PI * 2, m = [0, 1, 2].map((i) => g.a[i] * cos(t) + g.b[i] * sin(t)); return [[0, 1, 2].map((i) => g.p[i] + m[i] * g.r), m]; }, hex, k, surf);
    return rings;
  };
  // a turned piece at (x, z): [radius, height] up from the bottom, smooth
  const turned = (x, z, prof, hex, k = 1, surf = SATIN, n = 20, wave = null) => {
    skin(n, prof.length - 1, (u, v) => {
      const j = Math.round(v * (prof.length - 1)), [r, y] = prof[j], a = prof[Math.max(0, j - 1)], b = prof[Math.min(prof.length - 1, j + 1)], t = u * PI * 2, dr = b[0] - a[0], dy = b[1] - a[1], w = wave ? wave(t, y) : 1;
      return [[x + cos(t) * r * w, y, z + sin(t) * r * w], [cos(t) * dy, -dr, sin(t) * dy]];
    }, hex, k, surf);
  };
  // a box under a transform (a point in, a point out)
  const slab = (x0, x1, y0, y1, z0, z1, hex, k = 1, surf = SATIN, X = (p) => p) => {
    const o = X([0, 0, 0]), dir = (n) => { const q = X(n); return [q[0] - o[0], q[1] - o[1], q[2] - o[2]]; };
    const f = (ps, n) => { const m = dir(n); quad(ps.map(X), [m, m, m, m], hex, k, surf); };
    f([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0]); f([[x0, y0, z0], [x0, y0, z1], [x1, y0, z1], [x1, y0, z0]], [0, -1, 0]);
    f([[x0, y0, z1], [x0, y1, z1], [x1, y1, z1], [x1, y0, z1]], [0, 0, 1]); f([[x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z0]], [0, 0, -1]);
    f([[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], [-1, 0, 0]); f([[x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [x1, y0, z0]], [1, 0, 0]);
  };
  return { ball, tube, turned, slab, skin };
}
const spin = (ax, ay, az, at = [0, 0, 0]) => (p) => {
  let [x, y, z] = p, t;
  t = y * cos(ax) - z * sin(ax); z = y * sin(ax) + z * cos(ax); y = t;
  t = x * cos(ay) + z * sin(ay); z = -x * sin(ay) + z * cos(ay); x = t;
  t = x * cos(az) - y * sin(az); y = x * sin(az) + y * cos(az); x = t;
  return [x + at[0], y + at[1], z + at[2]];
};
const FLAME = '#ffb060';
const flame = (D, x, y, z, r = 0.03) => { D.ball([x, y + r * 1.4, z], [r, r * 2, r], FLAME, 1.9, SATIN, 8); };

// name: [[w, h, d] metres, draw(D, R)], stood on the floor, facing +z. `R` is a seeded roll.
export const ODDMENTS = Object.freeze({
  mushrooms: [[1.3, 1.35, 0.9], (D, R) => {
    const cap = ['#b8322a', '#c8742a', '#7a4a9a'][Math.floor(R() * 3)];
    for (const [x, z, h, r] of [[0, 0, 1.1, 0.46], [0.42, 0.18, 0.66, 0.27], [-0.42, 0.14, 0.48, 0.22], [-0.2, -0.26, 0.8, 0.25], [0.25, -0.24, 0.35, 0.15]]) {
      D.turned(x, z, [[r * 0.34, 0], [r * 0.24, h * 0.3], [r * 0.2, h * 0.75], [r * 0.24, h * 0.86]], '#e8dcc4', 1, SATIN, 14);
      D.turned(x, z, [[r * 0.2, h * 0.82], [r * 0.92, h * 0.84], [r, h * 0.88], [r * 0.9, h * 1.02], [r * 0.62, h * 1.14], [r * 0.28, h * 1.2], [0, h * 1.215]], cap, 1, GLOSS, 22);
      for (let i = 0; i < 7; i++) { const a = R() * 6.3, k = 0.25 + R() * 0.6, y = h * (1.2 - 0.27 * k * k); D.ball([x + cos(a) * r * k, y, z + sin(a) * r * k], [r * 0.11, r * 0.05, r * 0.11], '#f4ead8', 1, SATIN, 8); }
    }
  }],
  eyeball: [[0.9, 1.3, 0.9], (D, R) => {
    const iris = ['#3a7a9a', '#6a8a3a', '#9a6a2a'][Math.floor(R() * 3)];
    D.tube([[0.1, 0, -0.2], [-0.14, 0.18, -0.1], [0.08, 0.34, -0.12], [0, 0.55, -0.06]], [0.16, 0.09, 0.08, 0.12], '#a8443a', 1, GLOSS, 10);
    D.ball([0, 0.86, 0], 0.42, '#efe8dc', 1, GLOSS, 26);
    D.ball([0, 0.86, 0.10], [0.25, 0.25, 0.335], iris, 1, GLOSS, 20); D.ball([0, 0.86, 0.13], [0.12, 0.12, 0.32], '#050506', 1, GLOSS, 16); D.ball([0.09, 0.97, 0.375], 0.035, '#ffffff', 1.4, GLOSS, 8);
    for (let i = 0; i < 9; i++) { const a = R() * 6.3, q = (t) => { const e = 1.35 + t * 1.2, b = a + 0.3 * sin(t * 5 + i); return [cos(b) * sin(e) * 0.421, 0.86 + sin(b) * sin(e) * 0.421, cos(e) * 0.421]; }; D.tube([q(1), q(0.66), q(0.33), q(0)], [0.012, 0.009, 0.006, 0.002], '#a83a34', 1, GLOSS, 5, 3); }
  }],
  tree: [[1.5, 2.1, 1.5], (D, R) => {
    const green = ['#3a6a2a', '#8a3a5a', '#a8742a'][Math.floor(R() * 3)];
    D.tube([[0, 0, 0], [0.06, 0.4, 0.02], [-0.04, 0.8, 0], [0.02, 1.2, 0.03]], [0.17, 0.10, 0.085, 0.06], '#5a4230', 1, MATTE, 9);
    for (let i = 0; i < 5; i++) { const a = i * 1.26 + 0.4; D.tube([[cos(a) * 0.34, 0, sin(a) * 0.34], [cos(a) * 0.18, 0.05, sin(a) * 0.18], [0, 0.22, 0]], [0.02, 0.05, 0.08], '#4e3a2a', 1, MATTE, 7, 3); }
    for (let i = 0; i < 6; i++) {
      const a = i * 1.05 + R(), y = 0.85 + R() * 0.35, r = 0.4 + R() * 0.2, tip = [cos(a) * r, y + 0.4 + R() * 0.25, sin(a) * r];
      D.tube([[0, y, 0], [cos(a) * r * 0.5, y + 0.14, sin(a) * r * 0.5], tip], [0.05, 0.03, 0.012], '#5a4230', 1, MATTE, 6, 3);
      D.ball([tip[0], tip[1] + 0.06, tip[2]], [0.34, 0.24, 0.32], green, 0.8 + R() * 0.4, CLOTH, 12);
    }
    D.ball([0, 1.7, 0], [0.42, 0.32, 0.4], green, 1.05, CLOTH, 14);
  }],
  jellyfish: [[1.0, 1.7, 1.0], (D, R) => {
    const c = ['#b87ad8', '#7ab8d8', '#e08a9a'][Math.floor(R() * 3)], y = 1.25;
    D.turned(0, 0, [[0.02, y - 0.02], [0.30, y - 0.06], [0.44, y - 0.09], [0.47, y - 0.02], [0.43, y + 0.14], [0.32, y + 0.29], [0.16, y + 0.37], [0, y + 0.39]], c, 1.1, GLOSS, 28, (t) => 1 + 0.035 * sin(t * 8));
    for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283, r = 0.42, w = 0.07; D.tube([0, 1, 2, 3, 4].map((j) => [cos(a) * r * (1 - j * 0.09) + sin(j * 1.9 + i) * w, y - 0.05 - j * 0.24, sin(a) * r * (1 - j * 0.09) + cos(j * 1.7 + i) * w]), [0.018, 0.012, 0.009, 0.007, 0.002], c, 0.9, GLOSS, 5, 3); }
    for (let i = 0; i < 4; i++) { const a = i * 1.57; D.tube([0, 1, 2, 3].map((j) => [cos(a) * 0.12 + sin(j * 2 + i) * 0.06, y - 0.05 - j * 0.22, sin(a) * 0.12 + cos(j * 2 + i) * 0.06]), [0.06, 0.05, 0.04, 0.005], '#f0d8e8', 1, GLOSS, 7, 4); }
  }],
  snail: [[1.5, 1.2, 0.7], (D, R) => {
    const c = ['#a86a3a', '#7a4a8a', '#3a7a7a'][Math.floor(R() * 3)], pts = [], rs = [];
    for (let i = 0; i <= 26; i++) { const a = -1.2 + i * 0.52, r = 0.46 * Math.pow(0.915, i); pts.push([-0.12 + cos(a) * r, 0.66 + sin(a) * r, 0.0 + i * 0.006]); rs.push(0.24 * Math.pow(0.915, i)); }
    D.tube(pts, rs, (u, v) => (Math.floor(v * 34) % 3 ? c : '#e8d0a8'), 1, GLOSS, 14, 3);
    D.tube([[-0.75, 0.03, 0], [-0.3, 0.11, 0], [0.25, 0.13, 0], [0.52, 0.24, 0], [0.62, 0.48, 0]], [0.03, 0.13, 0.16, 0.13, 0.09], '#c8b48a', 1, GLOSS, 12);
    D.ball([0.64, 0.52, 0], [0.11, 0.1, 0.1], '#c8b48a', 1, GLOSS);
    for (const z of [-1, 1]) { D.tube([[0.66, 0.56, z * 0.04], [0.72, 0.72, z * 0.09], [0.76, 0.84, z * 0.12]], [0.022, 0.016, 0.014], '#c8b48a', 1, GLOSS, 6, 3); D.ball([0.765, 0.86, z * 0.122], 0.032, '#1a1410', 1, GLOSS, 8); }
  }],
  teapot: [[1.35, 1.0, 0.85], (D, R) => {
    const c = ['#3a5a8a', '#b84a3a', '#e8e0d0'][Math.floor(R() * 3)], prof = [[0.2, 0], [0.24, 0.03], [0.2, 0.06], [0.33, 0.16], [0.41, 0.34], [0.38, 0.52], [0.26, 0.66], [0.2, 0.69]];
    D.turned(0, 0, prof, c, 1, GLOSS, 28); D.turned(0, 0, [[0.21, 0.69], [0.19, 0.74], [0.08, 0.79], [0.02, 0.81]], c, 1.08, GLOSS, 24); D.ball([0, 0.85, 0], 0.05, '#c8a04a', 1, METAL, 10);
    D.tube([[0.34, 0.24, 0], [0.52, 0.34, 0], [0.58, 0.54, 0], [0.70, 0.66, 0]], [0.1, 0.07, 0.045, 0.045], c, 1, GLOSS, 12);
    D.tube([[-0.36, 0.52, 0], [-0.58, 0.56, 0], [-0.64, 0.38, 0], [-0.52, 0.22, 0], [-0.36, 0.2, 0]], [0.035, 0.04, 0.04, 0.035, 0.03], c, 1, GLOSS, 9);
    D.turned(0, 0, [[0.412, 0.33], [0.418, 0.35], [0.412, 0.37]], '#c8a04a', 1, METAL, 28);
  }],
  fish: [[1.7, 0.9, 0.5], (D, R) => {
    const c = ['#d8763a', '#4a7a9a', '#8a9a4a'][Math.floor(R() * 3)];
    D.tube([[0.78, 0.44, 0], [0.62, 0.45, 0], [0.3, 0.46, 0], [-0.1, 0.45, 0], [-0.42, 0.43, 0], [-0.58, 0.43, 0]], [0.05, 0.17, 0.27, 0.25, 0.10, 0.06], (u, v) => (Math.floor(v * 16) % 4 === 1 ? '#f2e8d8' : c), 1, GLOSS, 18);
    for (const q of [1, -1]) D.tube([[-0.56, 0.43, 0], [-0.7, 0.43 + q * 0.14, 0], [-0.84, 0.43 + q * 0.32, 0]], [0.05, 0.05, 0.012], c, 0.85, GLOSS, 8);
    for (let i = 0; i < 6; i++) D.tube([[0.32 - i * 0.1, 0.68 - i * 0.012, 0], [0.24 - i * 0.1, 0.86 - i * 0.02, 0]], [0.022, 0.006], c, 0.8, GLOSS, 5, 2);
    for (const z of [-1, 1]) { D.ball([0.60, 0.52, z * 0.135], [0.055, 0.055, 0.035], '#f4f0e4', 1, GLOSS, 10); D.ball([0.605, 0.52, z * 0.158], [0.03, 0.03, 0.02], '#0a0a0c', 1, GLOSS, 8); D.tube([[0.3, 0.36, z * 0.22], [0.16, 0.24, z * 0.34], [0.06, 0.2, z * 0.36]], [0.05, 0.05, 0.01], c, 0.85, GLOSS, 7, 3); }
    D.slab(-0.2, 0.2, 0, 0.2, -0.05, 0.05, '#3a2a1c', 1, SATIN);
  }],
  hand: [[0.85, 1.5, 0.5], (D, R) => {
    const c = ['#c89a78', '#7a5238', '#8a9a8a'][Math.floor(R() * 3)];
    D.tube([[0, 0, 0], [0, 0.3, 0], [0, 0.52, 0.01]], [0.17, 0.13, 0.16], c, 1, SATIN, 14); D.ball([0, 0.72, 0.01], [0.24, 0.27, 0.12], c, 1, SATIN, 18);
    [[-0.17, 0.90, -0.06, 0.36], [-0.055, 0.96, -0.02, 0.44], [0.06, 0.95, 0.02, 0.40], [0.17, 0.88, 0.06, 0.30]].forEach(([x, y, dx, l], i) => {
      const bend = 0.05 + 0.03 * i;
      D.tube([[x, y - 0.1, 0.01], [x + dx * 0.4, y + l * 0.4, 0.02 + bend * 0.4], [x + dx * 0.8, y + l * 0.75, 0.04 + bend * 1.6], [x + dx, y + l, 0.06 + bend * 3]], [0.066, 0.056, 0.05, 0.036], c, 1, SATIN, 10); D.ball([x + dx, y + l, 0.06 + bend * 3], 0.037, c, 1, SATIN, 8);
      D.ball([x + dx, y + l + 0.012, 0.035 + bend * 2.6], [0.024, 0.032, 0.02], '#e8c8b8', 1, GLOSS, 7);
    });
    D.tube([[0.2, 0.6, 0.03], [0.34, 0.74, 0.08], [0.4, 0.9, 0.12]], [0.085, 0.062, 0.042], c, 1, SATIN, 10); D.ball([0.4, 0.9, 0.12], 0.043, c, 1, SATIN, 8);
  }],
  cake: [[1.0, 1.15, 1.0], (D, R) => {
    const ice = ['#f0b8c8', '#b8d8e8', '#e8d8a8'][Math.floor(R() * 3)];
    let y = 0;
    for (const r of [0.48, 0.34, 0.2]) {
      D.turned(0, 0, [[r, y], [r + 0.012, y + 0.05], [r, y + 0.24], [r - 0.03, y + 0.28], [0, y + 0.285]], '#f4ece0', 1, SATIN, 30);
      D.turned(0, 0, [[r + 0.014, y + 0.18], [r + 0.026, y + 0.22], [r - 0.01, y + 0.29], [0, y + 0.295]], ice, 1, GLOSS, 40, (t) => 1 + 0.02 * sin(t * 13));
      for (let i = 0; i < Math.round(r * 34); i++) { const a = i / Math.round(r * 34) * 6.283; D.ball([cos(a) * r, y + 0.03, sin(a) * r], 0.034, ice, 1.05, SATIN, 7); }
      y += 0.28;
    }
    for (let i = 0; i < 5; i++) { const a = i * 1.257, x = cos(a) * 0.12, z = sin(a) * 0.12; D.turned(x, z, [[0.013, y], [0.013, y + 0.17], [0, y + 0.175]], i % 2 ? '#d84a4a' : '#4a8ad8', 1, SATIN, 8); flame(D, x, y + 0.18, z, 0.018); }
  }],
  tentacles: [[1.5, 1.5, 1.3], (D, R) => {
    const c = ['#5a3a6a', '#2a5a5a', '#7a3030'][Math.floor(R() * 3)];
    for (let i = 0; i < 7; i++) {
      const a = i * 0.898 + R() * 0.3, r = i ? 0.34 : 0, h = 0.8 + R() * 0.55, w = 0.16 + R() * 0.12, ph = R() * 6;
      const pts = [0, 1, 2, 3, 4, 5].map((j) => { const t = j / 5; return [cos(a) * (r + t * 0.12) + sin(ph + j * 1.2) * w * t, j === 5 ? h * 0.86 : h * Math.min(1, t * 1.22), sin(a) * (r + t * 0.1) + cos(ph + j * 1.1) * w * t]; });
      const g = D.tube(pts, [0.12, 0.10, 0.08, 0.055, 0.035, 0.008], c, 1, GLOSS, 10, 5);
      for (let j = 2; j < g.length - 5; j += 2) { const q = g[j]; for (const o of [-0.35, 0.35]) { const m = [0, 1, 2].map((x) => q.a[x] * cos(o) + q.b[x] * sin(o)); D.ball([0, 1, 2].map((x) => q.p[x] + m[x] * q.r * 0.96), q.r * 0.26, '#d8b8a8', 1, GLOSS, 6); } }
    }
    D.ball([0, 0, 0], [0.55, 0.12, 0.5], c, 0.8, GLOSS, 18);
  }],
  city: [[1.4, 1.5, 1.2], (D, R) => {
    for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) {
      const x = -0.58 + i * 0.232, z = -0.46 + j * 0.23, c = 1 - Math.hypot(x / 0.75, z / 0.6), h = 0.12 + Math.max(0, c) * (0.5 + R() * 0.85), w = 0.075 + R() * 0.025;
      D.slab(x - w, x + w, 0, h, z - w, z + w, ['#3a4048', '#4a4440', '#2e3a44', '#56504a'][Math.floor(R() * 4)], 1, SATIN);
      if (h > 0.6 && R() < 0.6) D.slab(x - w * 0.5, x + w * 0.5, h, h + 0.12, z - w * 0.5, z + w * 0.5, '#5a5f66', 1, SATIN);
      for (let y = 0.05; y < h - 0.04; y += 0.06) for (let q = -1; q <= 1; q++) for (const sd of [0, 1]) if (R() < 0.45) {
        const X = sd ? (p) => [x + w + 0.002, p[1], z + p[0]] : (p) => [x + p[0], p[1], z + w + 0.002], a = q * w * 0.6;
        D.skin(1, 1, (u, v) => [X([a - 0.014 + u * 0.028, y + v * 0.03]), sd ? [1, 0, 0] : [0, 0, 1]], R() < 0.75 ? '#ffcf8a' : '#8ad8ff', 1.5, SATIN);
      }
    }
  }],
  balloondog: [[1.25, 1.15, 0.5], (D, R) => {
    const c = ['#d83a4a', '#3a6ad8', '#d8a82a', '#c83ab8'][Math.floor(R() * 4)], B = (p, q, r) => { const m = [0, 1, 2].map((i) => (p[i] + q[i]) / 2); D.tube([p, m, q], [r * 0.45, r * 1.12, r * 0.45], c, 1, GLOSS, 14, 5); D.ball(p, r * 0.5, c, 1, GLOSS, 8); D.ball(q, r * 0.5, c, 1, GLOSS, 8); };
    for (const z of [-0.11, 0.11]) { B([0.3, 0.52, z * 0.7], [0.34, 0.06, z], 0.085); B([-0.34, 0.52, z * 0.7], [-0.38, 0.06, z], 0.085); B([0.46, 0.92, z * 0.4], [0.40, 1.13, z * 1.1], 0.065); }
    B([0.3, 0.56, 0], [-0.34, 0.56, 0], 0.12); B([0.33, 0.58, 0], [0.46, 0.88, 0], 0.085); B([0.46, 0.9, 0], [0.66, 0.84, 0], 0.09); B([-0.36, 0.58, 0], [-0.54, 0.94, 0], 0.05);
  }],
  flower: [[1.1, 1.8, 0.9], (D, R) => {
    const c = ['#d84a7a', '#e8b83a', '#7a5ad8', '#e8e0f0'][Math.floor(R() * 4)], y = 1.38;
    D.tube([[0, 0, 0], [0.08, 0.4, 0], [-0.03, 0.9, 0], [0, y, 0.02]], [0.045, 0.036, 0.03, 0.035], '#3a6a2a', 1, SATIN, 9);
    for (const q of [-1, 1]) D.tube([[0.03, 0.42 + q * 0.1, 0], [q * 0.22, 0.66 + q * 0.1, 0.05], [q * 0.44, 0.62 + q * 0.1, 0.1]], [0.03, 0.09, 0.006], '#3f7a30', 1, SATIN, 8);
    for (let i = 0; i < 11; i++) { const a = i / 11 * 6.283; D.tube([[cos(a) * 0.1, y + sin(a) * 0.1, 0.03], [cos(a) * 0.3, y + sin(a) * 0.3, 0.10], [cos(a) * 0.46, y + sin(a) * 0.46, 0.05]], [0.05, 0.1, 0.02], c, 1, SATIN, 8, 4); }
    D.ball([0, y, 0.06], [0.16, 0.16, 0.09], '#5a3a1a', 1, MATTE, 16);
  }],
  door: [[1.05, 2.1, 0.3], (D, R) => {
    const c = ['#7a2a24', '#2a4a3a', '#26324a', '#d8d0c0'][Math.floor(R() * 4)];
    for (const x of [-0.49, 0.43]) D.slab(x, x + 0.06, 0, 2.06, -0.07, 0.07, '#e4ddcc', 1, SATIN);
    D.slab(-0.52, 0.52, 2.04, 2.1, -0.08, 0.08, '#e4ddcc', 1, SATIN);
    // ajar on a light that isn't the room's
    D.slab(-0.43, 0.43, 0.004, 2.04, -0.02, -0.014, '#ffe2a8', 1.7, SATIN);
    const X = spin(0, -0.42, 0, [-0.43, 0, 0.0]);
    D.slab(0, 0.85, 0.01, 2.03, 0.0, 0.045, c, 1, GLOSS, X);
    for (const [y0, y1] of [[0.16, 0.86], [1.04, 1.86]]) for (const [a, b] of [[0.1, 0.39], [0.47, 0.76]]) D.slab(a, b, y0, y1, 0.045, 0.058, c, 0.82, GLOSS, X);
    D.ball(X([0.78, 0.98, 0.085]), 0.032, '#c8a04a', 1, METAL, 10);
  }],
  ladder: [[0.6, 2.6, 0.5], (D) => {
    const X = spin(-0.13, 0, 0);
    for (const x of [-0.24, 0.24]) D.slab(x - 0.025, x + 0.025, 0, 2.7, -0.035, 0.035, '#9a7a4a', 1, SATIN, X);
    for (let i = 0; i < 9; i++) D.slab(-0.23, 0.23, 0.22 + i * 0.29, 0.255 + i * 0.29, -0.02, 0.02, '#b08a54', 1, SATIN, X);
  }],
  egg: [[1.1, 1.15, 1.1], (D, R) => {
    const c = ['#e8e0cc', '#8ab8b0', '#c8a8c8'][Math.floor(R() * 3)];
    D.turned(0, 0, Array.from({ length: 15 }, (_, i) => { const t = i / 14 * PI; return [sin(t) * 0.36 * (1 - 0.14 * -cos(t)), 0.62 - cos(t) * 0.5]; }), c, 1, SATIN, 30);
    for (let i = 0; i < 44; i++) { const t = 0.35 + R() * 2.3, b = R() * 6.283, r = sin(t) * 0.36 * (1 + 0.14 * cos(t)); D.ball([cos(b) * r, 0.62 - cos(t) * 0.5, sin(b) * r], 0.008 + R() * 0.012, '#8a7a62', 1, SATIN, 6); }
    for (let i = 0; i < 26; i++) { const a = R() * 6.3, r = 0.36 + R() * 0.12, y = 0.04 + R() * 0.18, w = 0.9 + R() * 0.5; D.tube([0, 1, 2].map((j) => [cos(a + j * w * 0.5) * r, y + (j === 1 ? 0.03 : 0), sin(a + j * w * 0.5) * r]), [0.016, 0.02, 0.01], ['#6a5236', '#8a6e48', '#4e3c28'][i % 3], 1, MATTE, 5, 3); }
  }],
  telephone: [[1.0, 0.75, 0.8], (D, R) => {
    const c = ['#16161a', '#8a1c1c', '#c8bfa8'][Math.floor(R() * 3)];
    D.turned(0, 0, [[0.42, 0], [0.42, 0.06], [0.33, 0.14], [0.24, 0.32], [0.2, 0.42], [0, 0.43]], c, 1, GLOSS, 4 * 8);
    const X = spin(-0.75, 0, 0, [0, 0.26, 0.27]);
    for (let i = 0; i < 10; i++) { const a = -0.6 + i * 0.5; D.ball(X([cos(a) * 0.125, sin(a) * 0.125, 0.03]), 0.026, '#f0ead8', 1, SATIN, 8); }
    D.ball(X([0, 0, 0.02]), [0.075, 0.075, 0.03], '#c8a04a', 1, METAL, 12);
    for (const x of [-0.2, 0.2]) D.slab(x - 0.03, x + 0.03, 0.38, 0.52, -0.05, 0.05, c, 1, GLOSS);
    D.tube([[-0.38, 0.5, 0], [-0.3, 0.62, 0], [0, 0.655, 0], [0.3, 0.62, 0], [0.38, 0.5, 0]], [0.09, 0.05, 0.045, 0.05, 0.09], c, 1, GLOSS, 12);
    for (const q of [-1, 1]) D.turned(q * 0.38, 0, [[0.07, 0.44], [0.105, 0.45], [0.105, 0.5], [0.07, 0.54]], c, 1, GLOSS, 16);
    D.tube([0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => [-0.42 - 0.02 * i, 0.42 - i * 0.05, 0.05 * (i % 2 ? 1 : -1)]), [0.014, 0.014], c, 1, GLOSS, 5, 3);
  }],
  hourglass: [[0.75, 1.4, 0.75], (D) => {
    for (const y of [0, 1.3]) D.turned(0, 0, [[0.36, y], [0.37, y + 0.03], [0.37, y + 0.07], [0.34, y + 0.1], [0, y + 0.1]], '#5a3a22', 1, SATIN, 24);
    for (let i = 0; i < 4; i++) { const a = 0.78 + i * 1.571; D.turned(cos(a) * 0.31, sin(a) * 0.31, [[0.025, 0.1], [0.034, 0.4], [0.02, 0.7], [0.034, 1.0], [0.025, 1.3]], '#6a4628', 1, SATIN, 10); }
    D.turned(0, 0, [[0.2, 0.1], [0.27, 0.22], [0.27, 0.36], [0.16, 0.56], [0.03, 0.7], [0.16, 0.84], [0.27, 1.04], [0.27, 1.18], [0.2, 1.3]], '#9ab8c0', 0.8, GLOSS, 22);
    D.turned(0, 0, [[0.272, 1.0], [0.15, 0.82], [0.02, 0.69]], '#e0b060', 1, MATTE, 18); D.turned(0, 0, [[0.274, 0.11], [0.275, 0.24], [0.14, 0.4], [0, 0.48]], '#e0b060', 1, MATTE, 18);
  }],
  chairs: [[1.2, 1.9, 1.1], (D, R) => {
    const chair = (X, c) => {
      for (const x of [-0.19, 0.19]) for (const z of [-0.19, 0.19]) D.slab(x - 0.018, x + 0.018, 0, z < 0 ? 0.92 : 0.44, z - 0.018, z + 0.018, c, 1, SATIN, X);
      D.slab(-0.22, 0.22, 0.43, 0.47, -0.22, 0.22, c, 1.08, SATIN, X); for (const y of [0.6, 0.72, 0.84]) D.slab(-0.19, 0.19, y, y + 0.05, -0.205, -0.18, c, 1, SATIN, X);
    };
    chair(spin(0, 0.3, 0, [-0.25, 0, 0.05]), '#6a4428'); chair(spin(0, 2.1, 0, [0.32, 0, -0.1]), '#7a5232');
    chair(spin(PI, 0.7, 0.12, [0.02, 0.98, 0]), '#5a3a22'); chair(spin(0.12, 1.4, 0.2, [0.05, 0.94, 0.02]), '#8a6038'); chair(spin(1.45, 0.4, 0, [0.0, 1.62, -0.35]), '#6a4428');
  }],
  sheeted: [[0.85, 1.75, 0.8], (D) => {
    // somebody stood still under a dust sheet
    const f = (a) => (t, y) => 1 + a * Math.max(0, 1.25 - y) * (0.5 * sin(t * 7 + y * 2.5) + 0.35 * sin(t * 11 + 1 - y * 3));
    D.turned(0, 0, [[0.40, 0], [0.36, 0.15], [0.31, 0.45], [0.265, 0.8], [0.245, 1.1], [0.245, 1.28], [0.215, 1.38], [0.14, 1.45], [0.112, 1.5], [0.118, 1.58], [0.11, 1.67], [0.07, 1.73], [0, 1.75]], '#d8d2c4', 1, CLOTH, 44, f(0.11));
    for (const x of [-0.042, 0.042]) D.ball([x, 1.615, 0.1], [0.021, 0.028, 0.018], '#0a0a0c', 1, MATTE, 8);
  }],
  coffin: [[0.75, 2.0, 0.45], (D) => {
    const ps = [[-0.19, 0], [-0.34, 1.45], [-0.2, 1.95], [0.2, 1.95], [0.34, 1.45], [0.19, 0]];
    const side = (z0, z1, k, c) => { for (let i = 0; i < 6; i++) { const [a, b] = [ps[i], ps[(i + 1) % 6]], g = (q) => [q[0] * k, 1 + (q[1] - 1) * k], [p, q] = [g(a), g(b)], n = [-(q[1] - p[1]), q[0] - p[0], 0]; D.skin(1, 1, (u, v) => [[p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, z0 + (z1 - z0) * v], n], c, 1, GLOSS); } };
    const lid = (z, k, c, n = 1) => { const g = (q) => [q[0] * k, 1 + (q[1] - 1) * k]; for (let i = 0; i < 6; i++) { const p = g(ps[i]), q = g(ps[(i + 1) % 6]); D.skin(1, 1, (u, v) => [[v * (p[0] + (q[0] - p[0]) * u), 1 + v * (p[1] - 1 + (q[1] - p[1]) * u), z], [0, 0, n]], c, 1, GLOSS); } };
    side(-0.2, 0.14, 1, '#2e1c12'); lid(0.14, 1, '#38231a'); lid(-0.2, 1, '#2e1c12', -1); side(0.14, 0.17, 0.88, '#3e281c'); lid(0.17, 0.88, '#43301f');
    D.slab(-0.02, 0.02, 1.2, 1.62, 0.17, 0.185, '#c8a04a', 1, METAL); D.slab(-0.1, 0.1, 1.44, 1.48, 0.17, 0.185, '#c8a04a', 1, METAL);
    for (const x of [-1, 1]) for (const y of [0.5, 1.15]) D.tube([[x * 0.27, y - 0.1, 0.02], [x * 0.35, y, 0.04], [x * 0.3, y + 0.1, 0.02]], [0.014, 0.014, 0.014], '#c8a04a', 1, METAL, 7, 3);
  }],
  tooth: [[0.9, 1.15, 0.8], (D) => {
    for (const [x, z] of [[-0.2, 0.14], [0.2, 0.14], [0, -0.17]]) D.tube([[x * 1.05, 0.0, z * 1.05], [x * 1.25, 0.24, z * 1.25], [x, 0.55, z]], [0.05, 0.12, 0.2], '#d8c49a', 1, SATIN, 12);
    D.ball([0, 0.72, 0], [0.4, 0.26, 0.34], '#eee6d2', 1, GLOSS, 22);
    for (const [x, z] of [[-0.19, 0.15], [0.19, 0.15], [-0.18, -0.14], [0.2, -0.13]]) D.ball([x, 0.92, z], [0.17, 0.15, 0.16], '#f2ebd8', 1, GLOSS, 14);
    D.ball([0.03, 0.94, 0.02], [0.09, 0.07, 0.07], '#2a1c12', 1, MATTE, 10);
  }],
  cactus: [[1.0, 1.7, 0.6], (D) => {
    D.turned(0, 0, [[0.2, 0], [0.26, 0.26], [0.29, 0.27], [0.29, 0.33], [0.24, 0.33], [0, 0.31]], '#a8583a', 1, MATTE, 22);
    const arm = (pts, r) => { const g = D.tube(pts, [r, r * 1.05, r, r * 0.8], '#3e7a44', 1, SATIN, 16, 4); const e = pts[pts.length - 1]; D.ball(e, [r * 0.8, r * 0.7, r * 0.8], '#3e7a44', 1, SATIN, 12); for (let j = 1; j < g.length; j += 2) for (let i = 0; i < 6; i++) { const t = i * 1.047 + (j % 4) * 0.26, q = g[j], m = [0, 1, 2].map((x) => q.a[x] * cos(t) + q.b[x] * sin(t)); D.tube([0, 1.3].map((k) => [0, 1, 2].map((x) => q.p[x] + m[x] * (q.r + k * 0.035))), [0.005, 0.001], '#e8dcb0', 1, SATIN, 3, 1); } };
    arm([[0, 0.3, 0], [0, 0.7, 0], [0, 1.1, 0], [0, 1.48, 0]], 0.15); arm([[0.1, 0.72, 0], [0.32, 0.76, 0], [0.38, 0.94, 0], [0.38, 1.16, 0]], 0.09); arm([[-0.1, 0.56, 0], [-0.3, 0.6, 0], [-0.36, 0.74, 0], [-0.36, 0.9, 0]], 0.08);
    D.ball([0, 1.6, 0], [0.09, 0.06, 0.09], '#d84a7a', 1, SATIN, 10);
  }],
  clock: [[0.95, 1.25, 0.45], (D, R) => {
    const c = ['#8a1c1c', '#2a5a5a', '#c8a04a'][Math.floor(R() * 3)], y = 0.6;
    D.skin(36, 1, (u, v) => { const a = u * 6.283; return [[cos(a) * 0.43, y + sin(a) * 0.43, -0.14 + v * 0.28], [cos(a), sin(a), 0]]; }, c, 1, GLOSS);
    D.skin(36, 3, (u, v) => { const a = u * 6.283, r = 0.43 * v; return [[cos(a) * r, y + sin(a) * r, 0.135], [0, 0, 1]]; }, '#f2ecd8', 1, SATIN); D.skin(36, 1, (u, v) => { const a = u * 6.283, r = 0.43 * v; return [[cos(a) * r, y + sin(a) * r, -0.14], [0, 0, -1]]; }, c, 0.8, GLOSS);
    for (let i = 0; i < 12; i++) { const a = i * PI / 6, X = spin(0, 0, -a, [0, y, 0]); D.slab(-0.011, 0.011, i % 3 ? 0.34 : 0.3, 0.395, 0.135, 0.14, '#16161a', 1, MATTE, X); }
    for (const [a, l, w] of [[R() * 6.3, 0.21, 0.02], [R() * 6.3, 0.32, 0.013]]) D.slab(-w, w, -0.04, l, 0.142, 0.15, '#16161a', 1, MATTE, spin(0, 0, a, [0, y, 0]));
    for (const x of [-1, 1]) { D.ball([x * 0.26, 1.06, 0], [0.15, 0.1, 0.13], '#d8b050', 1, METAL, 14); D.tube([[x * 0.24, 0.24, 0], [x * 0.38, 0, 0]], [0.035, 0.022], '#d8b050', 1, METAL, 8, 2); }
    D.tube([[-0.07, 1.04, 0], [0, 1.19, 0], [0.07, 1.04, 0]], [0.016, 0.022, 0.016], '#d8b050', 1, METAL, 7); D.ball([0, 1.12, 0], 0.05, '#d8b050', 1, METAL, 9);
  }],
  duck: [[1.2, 1.1, 0.9], (D) => {
    D.ball([-0.06, 0.34, 0], [0.5, 0.34, 0.4], '#f0c020', 1, GLOSS, 24); D.tube([[-0.42, 0.42, 0], [-0.56, 0.56, 0], [-0.64, 0.7, 0]], [0.22, 0.12, 0.02], '#f0c020', 1, GLOSS, 12); D.ball([0.26, 0.8, 0], 0.27, '#f0c020', 1, GLOSS, 22);
    for (const q of [1, -1]) { D.ball([0.54, 0.755 + q * 0.024, 0], [0.13, 0.034, 0.11], '#e0601a', 1, GLOSS, 14); D.ball([0.43, 0.88, q * 0.14], [0.05, 0.055, 0.045], '#0c0c0e', 1, GLOSS, 9); D.ball([-0.1, 0.42, q * 0.34], [0.27, 0.16, 0.09], '#e8b418', 1, GLOSS, 14); }
  }],
  lips: [[1.7, 0.95, 0.75], (D, R) => {
    const c = ['#c01828', '#b03a6a', '#7a1430'][Math.floor(R() * 3)];
    D.tube([[-0.82, 0.42, 0.04], [-0.5, 0.26, 0.14], [0, 0.18, 0.18], [0.5, 0.26, 0.14], [0.82, 0.42, 0.04]], [0.03, 0.18, 0.24, 0.18, 0.03], c, 1, GLOSS, 18, 6);
    D.tube([[-0.82, 0.44, 0.02], [-0.45, 0.62, 0.0], [-0.16, 0.7, -0.02], [0, 0.62, -0.02], [0.16, 0.7, -0.02], [0.45, 0.62, 0.0], [0.82, 0.44, 0.02]], [0.03, 0.14, 0.19, 0.16, 0.19, 0.14, 0.03], c, 0.95, GLOSS, 18, 6);
    D.ball([0, 0.42, 0.04], [0.6, 0.07, 0.12], '#efe8da', 1, GLOSS, 18);
  }],
  chessman: [[0.65, 1.55, 0.65], (D, R) => {
    const c = R() < 0.5 ? '#ece4d0' : '#1c1a1c';
    D.turned(0, 0, [[0.31, 0], [0.32, 0.06], [0.28, 0.12], [0.29, 0.16], [0.22, 0.22], [0.13, 0.4], [0.1, 0.72], [0.115, 0.92], [0.2, 0.96], [0.2, 0.99], [0.13, 1.02], [0.15, 1.12], [0.2, 1.28], [0.205, 1.31], [0.12, 1.36], [0, 1.38]], c, 1, GLOSS, 28);
    D.slab(-0.025, 0.025, 1.36, 1.54, -0.02, 0.02, c, 1, GLOSS); D.slab(-0.075, 0.075, 1.43, 1.48, -0.02, 0.02, c, 1, GLOSS);
  }],
  moon: [[1.1, 1.5, 1.1], (D, R) => {
    D.skin(64, 34, (u, v) => {
      const t = u * 6.283, e = (v - 0.5) * PI, n = [cos(e) * cos(t), sin(e), cos(e) * sin(t)];
      return [[n[0] * 0.5, 0.95 + n[1] * 0.5, n[2] * 0.5], n];
    }, (u, v) => { const t = u * 6.283, q = 0.5 + 0.3 * sin(2 * t + 3.1 * sin(v * 6)) + 0.2 * sin(3 * t + v * 11), k = Math.max(0, Math.min(1, (q - 0.45) * 3)), c = (a, b) => Math.round(a + (b - a) * k).toString(16).padStart(2, '0'); return '#' + c(0xd8, 0x8e) + c(0xd4, 0x8d) + c(0xc4, 0x88); }, 1.05, MATTE);
    for (let i = 0; i < 10; i++) { const t = R() * 6.3, e = (R() - 0.5) * 2.2, n = [cos(e) * cos(t), sin(e), cos(e) * sin(t)], r = 0.03 + R() * 0.07; D.ball([n[0] * 0.485, 0.95 + n[1] * 0.485, n[2] * 0.485], r, '#77766f', 1, MATTE, 9); }
  }],
  candle: [[0.7, 1.6, 0.7], (D, R) => {
    D.turned(0, 0, [[0.34, 0], [0.35, 0.03], [0.3, 0.08], [0.2, 0.09]], '#b08a3a', 1, METAL, 24);
    D.turned(0, 0, [[0.2, 0.06], [0.185, 0.4], [0.18, 0.9], [0.185, 1.2], [0.17, 1.27], [0.1, 1.25], [0, 1.23]], '#ece0c4', 1, SATIN, 24, (t, y) => 1 + 0.05 * sin(t * 5 + y * 3));
    for (let i = 0; i < 9; i++) { const a = R() * 6.3, l = 0.25 + R() * 0.7; D.tube([[cos(a) * 0.18, 1.26, sin(a) * 0.18], [cos(a) * 0.2, 1.26 - l * 0.6, sin(a) * 0.2], [cos(a) * 0.205, 1.26 - l, sin(a) * 0.205]], [0.022, 0.024, 0.036], '#f2e8d0', 1, SATIN, 7, 3); }
    D.tube([[0, 1.22, 0], [0.01, 1.32, 0]], [0.012, 0.008], '#1a1410', 1, MATTE, 5, 1); flame(D, 0.01, 1.32, 0, 0.055);
  }],
  skull: [[0.85, 1.0, 1.0], (D) => {
    const c = '#ddd2b8';
    D.ball([0, 0.62, -0.08], [0.36, 0.36, 0.43], c, 1, SATIN, 24); D.ball([0, 0.4, 0.2], [0.26, 0.2, 0.2], c, 1, SATIN, 16);
    for (const x of [-1, 1]) { D.ball([x * 0.145, 0.55, 0.29], [0.1, 0.095, 0.08], '#0a0808', 1, MATTE, 12); D.ball([x * 0.26, 0.42, 0.2], [0.09, 0.05, 0.12], c, 1, SATIN, 10); D.tube([[x * 0.26, 0.34, -0.02], [x * 0.24, 0.12, 0.08], [x * 0.1, 0.07, 0.32]], [0.05, 0.06, 0.055], c, 0.95, SATIN, 9); }
    D.tube([[-0.11, 0.075, 0.32], [0, 0.07, 0.36], [0.11, 0.075, 0.32]], [0.055, 0.06, 0.055], c, 0.95, SATIN, 9);
    D.ball([0, 0.42, 0.375], [0.035, 0.055, 0.03], '#0a0808', 1, MATTE, 8);
    for (let i = 0; i < 8; i++) for (const y of [0.235, 0.155]) { const x = -0.14 + i * 0.04; D.ball([x, y, 0.36 - x * x * 2.2], [0.019, 0.036, 0.02], '#efe8d4', 1, GLOSS, 7); }
  }],
  icecream: [[0.9, 1.75, 0.9], (D, R) => {
    D.turned(0, 0, [[0.02, 0.02], [0.33, 0.98], [0.34, 1.0], [0, 1.0]], (u, v) => (Math.floor(u * 24) % 2 ? '#c8924a' : '#b07c3a'), 1, MATTE, 24);
    const c = ['#f0b8c8', '#c8e0b0', '#8a5a3a', '#f4ecd8'];
    [[0, 1.1, 0, 0.35], [0.14, 1.42, 0.02, 0.27], [-0.16, 1.4, -0.03, 0.26]].forEach(([x, y, z, r], i) => D.turned(x, z, Array.from({ length: 9 }, (_, j) => { const t = j / 8 * PI; return [sin(t) * r * (j === 1 ? 1.35 : 1), y - cos(t) * r * 0.92]; }), c[(i + Math.floor(R() * 4)) % 4], 1, SATIN, 24, (t) => 1 + 0.025 * sin(t * 9 + i)));
    for (let i = 0; i < 4; i++) { const a = R() * 6.3; D.tube([[cos(a) * 0.33, 0.98, sin(a) * 0.33], [cos(a) * 0.3, 0.84, sin(a) * 0.3], [cos(a) * 0.27, 0.7 + R() * 0.1, sin(a) * 0.27]], [0.04, 0.035, 0.03], c[0], 1, GLOSS, 7, 3); }
  }],
});
// what ROOM already draws that reads as a thing on its own, away from any wall: its size, [w, d, h] metres
// ⚠ not the cat statue: its mesh is 200,000 triangles and seconds to build
export const ROOM_FORMS = Object.freeze({
  piano: [1.5, 0.65, 1.25], jukebox: [0.95, 0.62, 1.55], telescope: [0.6, 0.6, 1.55], fountain: [0.8, 0.36, 1.15], bonsai: [0.62, 0.42, 0.95], lantern: [0.42, 0.42, 1.4],
  slots: [0.76, 0.72, 2.12], bath: [0.8, 1.75, 0.6], treadmill: [0.85, 1.9, 1.4], organ: [1.9, 0.8, 1.35], tank: [1.2, 1.2, 1.3], hookah: [0.34, 0.34, 0.78], wingback: [0.86, 0.86, 1.15],
  easel: [0.8, 0.7, 1.9], trophy: [1.1, 1.1, 2.2], tattoochair: [0.62, 1.95, 0.95], boombox: [0.66, 0.2, 0.36], mopbucket: [0.42, 0.42, 1.36], bunk: [0.8, 2.0, 1.8], armchair: [0.82, 0.84, 0.92],
});

// a painted material's own colour, near enough, where only its tint is in the vertices (the pictures aren't carried)
const PAINT = { roomWeave: 0.72, roomTicking: 0.85, roomCanvas: 0.7, roomSteel: 0.62, roomBrushed: 0.62 }, WOODY = [0.42, 0.27, 0.155];
const paintOf = (key) => (/Wood|Oak|Boards|Teak|Butcher/.test(key) ? WOODY : /Marble|Stone|Tile|Subway|Plaster|Laminate/.test(key) ? [0.72, 0.71, 0.68] : /Noir/.test(key) ? [0.06, 0.06, 0.07] : [PAINT[key] || 0.6, PAINT[key] || 0.6, PAINT[key] || 0.6]);

const roll = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

// The size a stand-in is made at: its own, brought down or up to sit about where the piece does.
// `top` is the room's height: nothing is made taller than will stand in it.
export function oddSize(dims, piece, top = 2.6) {
  const own = Math.max(dims[0], dims[2]), room = Math.max(0.55, Math.hypot(piece.w, piece.d) * 0.95);
  return Math.min(Math.max(0.5, Math.min(1.2, room / own)), Math.max(0.3, (top - (piece.y0 || 0) - 0.12) / dims[1]));
}
// One stand-in for `piece` of layout `L`: { batch, w, h, d } (its box in its own frame, metres), or null if it won't draw.
// `name` an ODDMENTS or ROOM_FORMS name, or 'like:<id>' for another piece of the same room.
export function oddment(L, piece, name, seed = 1) {
  const other = String(name).startsWith('like:') ? L.placed.find((q) => String(q.id) === name.slice(5)) : null;
  if (other || ROOM_FORMS[name]) {
    const d0 = other ? [other.w, other.d, other.h] : ROOM_FORMS[name], k = oddSize([d0[0], d0[2], d0[1]], piece, L.h);
    if (!d0.every((x) => x > 0)) return null;
    const p = { ...(other || {}), id: 'odd', arche: other?.arche || 'prop', form: other ? other.form : name, u: piece.u, v: piece.v, turn: piece.turn, y0: piece.y0 || 0, w: d0[0] * k, d: d0[1] * k, h: d0[2] * k, on: null, wall: null, wear: other?.wear || 0.1, seed: other?.seed || seed };
    const batch = pieceBatch(L, p, { tint: paintOf });
    return batch ? { batch, w: p.w, h: p.h, d: p.d } : null;
  }
  const O = ODDMENTS[name];
  if (!O) return null;
  const k = oddSize(O[0], piece, L.h), K = roomKit(L, (_, __, col) => col, { cell: 9, glow: GLOW }), [fu, fv] = facing(piece.turn);
  K.lift(piece.y0 || 0);
  O[1](pen(K, K.frame(piece.u, piece.v, fu, fv), k), roll(seed));
  return K.solid.n ? { batch: { data: K.solid.data.slice(0, K.solid.n * STRIDE), n: K.solid.n }, w: O[0][0] * k, h: O[0][1] * k, d: O[0][2] * k } : null;
}
// Several of them as the one batch the room hangs.
export function joinBatches(list) {
  const n = list.reduce((a, b) => a + b.n, 0);
  if (!n) return null;
  const out = createBatch(n); let at = 0;
  for (const b of list) { out.data.set(b.data.subarray(0, b.n * STRIDE), at); at += b.n * STRIDE; }
  out.n = n;
  return out;
}
