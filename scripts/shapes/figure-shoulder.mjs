// THE SHOULDER, JOINED (client/game/js/panels/figure-shoulder.js, docs/proposals/hd-figure.md): the torso and the arm,
// and a top and its sleeves, are one surface where they meet.
//
// Before the join the arm stood up over the slope from the neck as a peg, every sleeve over it read as a pad, and a
// pose opened a crease between the two. None of that fails anything else, so this checks what a picture would show:
//   - from the neck out to the arm the shoulder's line only falls: it never climbs back up by more than RISE
//   - the two parts run together at the seam: beyond the shoulder's plane the chest is in the arm's surface or under it,
//     so it can't stand out over it as a plate
//   - they stay together in a pose: where they touch, they're skinned alike, whichever way the arm goes
//   - with the arm straight out, the skin over the joint is let out to meet the deltoid (levelCap, and capRound in
//     gl/figure-hd.js), so the line from the neck to the arm has no notch in it
//   - every build at one level of detail is the same mesh, vertex for vertex, which the street's bodies need (actor3d.js)
//   - and it's all finite, dressed, bare, sleeveless and with the join off
//   node scripts/shapes/figure-shoulder.mjs [--report]
import { readFileSync } from 'node:fs';
import { buildFigure } from '../../client/game/js/panels/figure.js';

const REPORT = process.argv.includes('--report'), problems = [];
const report = (...a) => { if (REPORT) console.log(...a); };
const RISE = 0.0035;      // m: how far the line may climb again on its way out
// m: how far past the arm's own surface the fillet may carry the chest, a quarter of its reach and a little. The light
// level's arm is fewer, flatter faces, which stand a few millimetres inside the round they're cut from
const OVER = { hd: 0.0125, lite: 0.019 };
// m: how far the line may drop between the neck and the arm, with the arm straight out: a hollow, not a cut (it was up to
// 38 mm). The light level has only the two points either side of it to go by
const NOTCH = { hd: 0.0155, lite: 0.0205 };
const APART = 0.22;       // the most two touching points may differ in how much of each the upper arm has
const BARE = { top: false, legs: false, shoes: false };
const WHO = [['average', 0.5], ['average', 0.1], ['average', 0.9], ['stocky', 0.6], ['stocky', 0.7], ['woman', 0.5], ['woman', 0.9]];
const WORN = [['bare', { cut: 'tee', wear: BARE }, /^torso/, /^armL/], ['tee', { cut: 'tee' }, /^top/, /^sleeveL/], ['coat', { cut: 'coat' }, /^top/, /^sleeveL/], ['tank', { cut: 'tank' }, /^(top|torso)/, /^armL/]];

const partsOf = (F, re) => F.parts.filter((p) => re.test(p.name));
// the top of a set of parts seen from the front: the highest point at each x
function line(F, parts, xs, P = F.P) {
  const out = xs.map(() => -1);
  for (const p of parts) for (let t = p.start; t < p.start + p.count; t += 3) for (let e = 0; e < 3; e++) {
    const a = F.I[t + e] * 3, b = F.I[t + (e + 1) % 3] * 3, xa = P[a], xb = P[b];
    for (let k = 0; k < xs.length; k++) if ((xa < xs[k]) !== (xb < xs[k])) out[k] = Math.max(out[k], P[a + 1] + (P[b + 1] - P[a + 1]) * (xs[k] - xa) / (xb - xa));
  }
  return out;
}
// how much of a vertex the left upper arm has: every bone from the shoulder out, so a rename shows as a failure below
const armShare = (F, v, bones) => { let s = 0; for (let k = 0; k < 4; k++) if (bones.has(F.B[v * 4 + k])) s += F.W[v * 4 + k]; return s; };
// the bones a sleeveless arm hangs from at mid upper arm, which are the arm's
const armBones = (F) => { const set = new Set(); for (const p of partsOf(F, /^(armL|sleeveL)/)) for (let v = p.v0; v < p.v0 + p.nv; v++) if (F.P[v * 3 + 1] < 1.24 && F.P[v * 3 + 1] > 1.2) for (let k = 0; k < 4; k++) if (F.W[v * 4 + k] > 0.3) set.add(F.B[v * 4 + k]); return set; };

// the least distance from a point to a part's triangles near it, and which side of the nearest one it's on
function toSurface(F, tris, p) {
  let best = 1, side = 0;
  for (const [a, b, c] of tris) {
    const A = [F.P[a], F.P[a + 1], F.P[a + 2]], u = [F.P[b] - A[0], F.P[b + 1] - A[1], F.P[b + 2] - A[2]], v = [F.P[c] - A[0], F.P[c + 1] - A[1], F.P[c + 2] - A[2]], w = [p[0] - A[0], p[1] - A[1], p[2] - A[2]];
    const uu = u[0] * u[0] + u[1] * u[1] + u[2] * u[2], uv = u[0] * v[0] + u[1] * v[1] + u[2] * v[2], vv = v[0] * v[0] + v[1] * v[1] + v[2] * v[2], wu = w[0] * u[0] + w[1] * u[1] + w[2] * u[2], wv = w[0] * v[0] + w[1] * v[1] + w[2] * v[2], D = uv * uv - uu * vv;
    if (Math.abs(D) < 1e-16) continue;
    let s = (uv * wv - vv * wu) / D, t = (uv * wu - uu * wv) / D;
    s = Math.max(0, Math.min(1, s)); t = Math.max(0, Math.min(1 - s, t));
    const d = [w[0] - s * u[0] - t * v[0], w[1] - s * u[1] - t * v[1], w[2] - s * u[2] - t * v[2]], l = Math.hypot(...d);
    if (l < best) { best = l; const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; side = d[0] * n[0] + d[1] * n[1] + d[2] * n[2]; }
  }
  return side > 0 ? best : -best;
}

// THE ARM STRAIGHT OUT: every point swung about the joint by as much of a quarter turn as it has of the arm, which is what
// the bones do to it, after the shader's own let-out (capRound, the one sum here that's written twice: the numbers are
// looked for in its source below). Returns how far the top line drops below the lower of its two sides.
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, lx = Array.from({ length: 33 }, (_, i) => 0.1 + i * 0.005);
function notch(F, parts, bones, [out, inn]) {
  const P = Float32Array.from(F.P);
  for (const p of parts) for (let v = p.v0; v < p.v0 + p.nv; v++) {
    if (F.P[v * 3] < 0.05 || F.P[v * 3 + 1] < 1.1) continue;
    const x = F.P[v * 3] - 0.195, y = F.P[v * 3 + 1] - 1.39, z = F.P[v * 3 + 2] + 0.01, l = Math.hypot(x, y, z) + 1e-4, q = Math.atan2(x, y), g = (q - 0.7) / (q < 0.7 ? 1.2 : 0.7), h = q / 0.45 - 4.4;
    const k = 1 + (F.P[v * 3] < 0.1 ? 0 : out * (Math.exp(-g * g) - inn * Math.exp(-h * h)) * (1 - z * z / l / l) * smooth(0.13, 0.095, l) / l), a = armShare(F, v, bones) * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
    P[v * 3] = 0.195 + k * (c * x - s * y); P[v * 3 + 1] = 1.39 + k * (s * x + c * y);
  }
  const Y = line(F, parts, lx, P); let deep = 0;
  for (let i = 1; i < Y.length - 1; i++) deep = Math.max(deep, Math.min(Math.max(...Y.slice(0, i)), Math.max(...Y.slice(i + 1))) - Y[i]);
  return deep;
}
if (!readFileSync(new URL('../../client/game/js/panels/gl/figure-hd.js', import.meta.url), 'utf8').includes('g = (q - 0.7) / (q < 0.7 ? 1.2 : 0.7), h = q / 0.45 - 4.4;')) problems.push('capRound in gl/figure-hd.js has other numbers than notch() here: change both');
let cut0 = 0, cut1 = 0;

const xs = Array.from({ length: 20 }, (_, i) => 0.085 + i * 0.01), counts = {};
for (const [what, key, reT, reA] of WORN) for (const level of ['hd', 'lite']) for (const [build, weight] of WHO) {
  const F = buildFigure({ ...key, level, sculpt: true, build, weight, anat: 1 }), name = `${what} ${level} ${build} w${weight}`, T = partsOf(F, reT), A = partsOf(F, reA);
  if (F.P.some((v) => !Number.isFinite(v)) || F.N.some((v) => !Number.isFinite(v))) { problems.push(`${name} has a non-finite position or normal`); continue; }
  if (!T.length || !A.length) { problems.push(`${name} has no ${T.length ? 'arm' : 'torso'} to look at: a part was renamed`); continue; }
  const id = `${what} ${level}`; counts[id] ??= F.nv;
  if (F.nv !== counts[id]) problems.push(`${name} has ${F.nv} vertices, and the build before it ${counts[id]}`);

  // the line from the neck out
  let low = 9, rise = 0, at = 0;
  line(F, [...T, ...A], xs).forEach((y, k) => { if (y < 0) return; if (y - low > rise) { rise = y - low; at = xs[k]; } low = Math.min(low, y); });
  if (rise > RISE) problems.push(`${name}: the shoulder climbs ${(rise * 1000).toFixed(1)} mm again at ${(at * 100).toFixed(0)} cm out: a pad or a peg`);

  // the seam, at the detail people are looked at in
  const tris = []; for (const p of A) for (let t = p.start; t < p.start + p.count; t += 3) { const q = [F.I[t] * 3, F.I[t + 1] * 3, F.I[t + 2] * 3]; if (q.some((i) => F.P[i + 1] > 1.27)) tris.push(q); }
  const bones = armBones(F), av = []; for (const p of A) for (let v = p.v0; v < p.v0 + p.nv; v++) if (F.P[v * 3 + 1] > 1.35) av.push(v);
  let over = 0, apart = 0, met = 0;
  for (const p of T) for (let v = p.v0; v < p.v0 + p.nv; v++) {
    const q = [F.P[v * 3], F.P[v * 3 + 1], F.P[v * 3 + 2]];
    if (q[0] > 0.165 && q[1] > 1.34) over = Math.max(over, toSurface(F, tris, q));
    if (q[0] < 0.1 || q[1] < 1.36) continue;
    for (const a of av) if (Math.hypot(F.P[a * 3] - q[0], F.P[a * 3 + 1] - q[1], F.P[a * 3 + 2] - q[2]) < 0.006) { met++; apart = Math.max(apart, Math.abs(armShare(F, v, bones) - armShare(F, a, bones))); }
  }
  if (what !== 'tank' && over > OVER[level]) problems.push(`${name}: the chest stands ${(over * 1000).toFixed(1)} mm out over the arm`);
  if (level === 'hd' && what !== 'tank' && met < 6) problems.push(`${name}: only ${met} places where the arm and the torso touch over the top of the shoulder`);
  if (apart > APART) problems.push(`${name}: where they touch, the arm has ${apart.toFixed(2)} more of one part than of the other, so a raised arm opens the seam`);
  const was = notch(F, [...T, ...A], bones, [0, 0]), now = notch(F, [...T, ...A], bones, F.cap || [0, 0]); cut0 = Math.max(cut0, was); cut1 = Math.max(cut1, now);
  if (now > NOTCH[level]) problems.push(`${name}: with the arm straight out, the line drops ${(now * 1000).toFixed(1)} mm between the neck and the arm`);
  report(`${name.padEnd(26)} notch ${(was * 1000).toFixed(1).padStart(5)} to ${(now * 1000).toFixed(1).padStart(4)} mm (${(F.cap || [0, 0]).map((v) => v.toFixed(3)).join(' ')})  rise ${(rise * 1000).toFixed(1).padStart(5)} mm  over ${(over * 1000).toFixed(1).padStart(5)} mm  met ${String(met).padStart(3)}  apart ${apart.toFixed(2)}`);
}
if (problems.length) { console.error(`✗ figure-shoulder — ${problems.length} problem(s):\n` + problems.slice(0, 40).map((p) => '  ' + p).join('\n')); process.exit(1); }
console.log(`✓ figure-shoulder — ${WORN.length * 2 * WHO.length} shoulders are one line from the neck to the arm, and stay together; with the arm out the deepest notch is ${(cut1 * 1000).toFixed(0)} mm, ${(cut0 * 1000).toFixed(0)} without the let-out`);
