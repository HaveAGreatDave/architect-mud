// kit-coplanar: do any two faces of the street kit's bridges lie in one plane and overlap?
//
//   node scripts/shapes/kit-coplanar.mjs            # gate
//   node scripts/shapes/kit-coplanar.mjs --report   # every pair
//
// Two faces in the same plane that overlap z-fight: the depth test can't pick one, so the patch
// flashes between them as the camera moves. The footbridge's lift cars sat on the plinth that way and
// flickered at rest. This draws a footbridge tile and each upper bridge, near, with the cars and the
// static pass together (the renderer draws both into one depth buffer), and fails on any pair facing
// the same way that share a plane, overlap by more than a sliver and differ in colour or material.
// Faces facing opposite ways are left alone: one of them is a back face.
import { drawStreetKit, M } from '../../client/game/js/panels/glass/street-kit.js';

const REPORT = process.argv.includes('--report');
const PLANE = 1e-6;   // plane tolerance, in tiles

function faces(o) {
  const out = [];
  drawStreetKit({
    dx: 0, dy: 0, seed: 7, now: 1000, night: 0.8, alpha: 1, near: true, s0: 905, ...o,
    face: (pts, rgb, a, n, mat) => out.push({ pts, rgb, a, mat: n ? mat : 'lit', part: o.part || 'all' }),
    light() {}, text() {}, line() {}, steam() {},
  });
  return out;
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function plane(f) {
  const p = f.pts;
  let n = [0, 0, 0];
  for (let i = 0; i < p.length; i++) { const c = cross(p[i], p[(i + 1) % p.length]); n = [n[0] + c[0], n[1] + c[1], n[2] + c[2]]; }
  const l = Math.hypot(...n);
  if (l < 1e-12) return null;
  n = n.map((x) => x / l);
  return { n, d: dot(n, p[0]) };
}
// Overlap of two convex polygons in their shared plane, by area of the clipped polygon.
function project(pts, n) {
  const ax = Math.abs(n[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = cross(n, ax), lu = Math.hypot(...u), uu = u.map((x) => x / lu), vv = cross(n, uu);
  return pts.map((p) => [dot(p, uu), dot(p, vv)]);
}
const area = (P) => { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
function clip(subj, clipP) {
  if (area(clipP) < 0) clipP = [...clipP].reverse();
  let out = subj;
  for (let i = 0; i < clipP.length && out.length; i++) {
    const a = clipP[i], b = clipP[(i + 1) % clipP.length], inside = (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= -1e-12;
    const inp = out; out = [];
    for (let j = 0; j < inp.length; j++) {
      const P = inp[j], Q = inp[(j + 1) % inp.length], pi = inside(P), qi = inside(Q);
      if (pi) out.push(P);
      if (pi !== qi) {
        const dx = Q[0] - P[0], dy = Q[1] - P[1], ex = b[0] - a[0], ey = b[1] - a[1];
        const t = (ex * (P[1] - a[1]) - ey * (P[0] - a[0])) / (ey * dx - ex * dy);
        out.push([P[0] + t * dx, P[1] + t * dy]);
      }
    }
  }
  return out;
}

const CASES = [
  ['footbridge', { place: { axis: 'ns', arms: 'ns', run: { i: 1, n: 2 }, cross: false, bridge: true, span: null, level: 0, inner: 0 } }],
  ['footbridge, two-wide', { place: { axis: 'ns', arms: 'ns', run: { i: 1, n: 2 }, cross: false, bridge: true, span: null, level: 0, inner: 1 } }],
  ['service', { place: { axis: 'ns', arms: 'ns', run: { i: 0, n: 3 }, cross: false, bridge: false, span: 'service', level: 0, inner: 0 }, s0: 904 }],
  ['skybridge', { place: { axis: 'ew', arms: 'ew', run: { i: 0, n: 3 }, cross: false, bridge: false, span: 'sky', level: 0, inner: 0 }, s0: 890 }],
  ['executive', { place: { axis: 'ns', arms: 'ns', run: { i: 0, n: 3 }, cross: false, bridge: false, span: 'exec', level: 0, inner: 0 }, s0: 907 }],
];
const found = [];
for (const [name, o] of CASES) {
  const all = [...faces({ ...o, part: 'static' }), ...faces({ ...o, part: 'dynamic' })]
    .map((f) => ({ ...f, pl: plane(f) })).filter((f) => f.pl && f.a > 0.5);
  const seen = new Set();
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const A = all[i], B = all[j];
    if (dot(A.pl.n, B.pl.n) < 1 - 1e-9 || Math.abs(A.pl.d - B.pl.d) > PLANE) continue;
    if (String(A.rgb) === String(B.rgb) && A.mat === B.mat) continue;
    const o2 = clip(project(A.pts, A.pl.n), project(B.pts, A.pl.n));
    if (o2.length < 3) continue;
    const ar = Math.abs(area(o2));
    // Under 10 cm² is left: a vent's grate under a guide strip at kerb level, never seen to flash.
    if (ar < M(0.1) * M(0.1) / 10) continue;
    const key = `${name} ${A.rgb}/${A.mat} ${B.rgb}/${B.mat} n=${A.pl.n.map((x) => x.toFixed(2))} d=${A.pl.d.toFixed(4)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const bb = (f) => [0, 1, 2].map((k) => { const v = f.pts.map((q) => q[k] / M(1)); return Math.min(...v).toFixed(2) + '..' + Math.max(...v).toFixed(2); }).join(' ');
    found.push(`${key}  (${(ar / M(1) / M(1)).toFixed(4)} m²)` + (REPORT ? `
      A ${bb(A)}
      B ${bb(B)}` : ''));
  }
}
if (found.length) {
  console.log(`kit-coplanar: ${found.length} z-fighting pair(s)`);
  for (const f of REPORT ? found : found.slice(0, 20)) console.log('  ' + f);
  process.exit(1);
}
