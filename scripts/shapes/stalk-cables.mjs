// The eye arms' cables (figure.js STALK_CABLES), at rest: each runs along the top of its own arm and in its own lane to
// its own socket on the port on the back of the neck, and none touches another or anything it passes. Checks every
// cable against every other (2 mm apart) and against the other arms, their scopes, the neck strut and its ram, the
// junction, the crest fin, the hinge and the neck column (1 mm clear). A cable's last stretch into its socket is
// allowed to meet the port.
import { EYE_STALKS as E, STALK_CABLES as SC, NECK_REACH as NR } from '../../client/game/js/panels/figure.js';

const q = (a, b, c, t) => [0, 1, 2].map((k) => (1 - t) * (1 - t) * a[k] + 2 * (1 - t) * t * b[k] + t * t * c[k]);
const sub = (a, b) => a.map((v, k) => v - b[k]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const segD = (p, a, b) => { const ab = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1))); return Math.hypot(...sub(p, a.map((v, k) => v + ab[k] * t))); };

const pts = SC.map((runs, i) => {
  const r = E[i].parent === 'chest' ? 0.0042 : 0.0028, o = [];
  runs.forEach((R, j) => { for (let s = 0; s <= 24; s++) o.push({ p: q(...R, s / 24), j, last: j === runs.length - 1, t: s / 24, r }); });
  return o;
});
const J = [0, 1.588 + NR[1], NR[2] - 0.005];
const solids = [];
for (const e of E) {
  const r = e.parent === 'chest' ? 0.012 : 0.0072;
  solids.push({ own: e.i, n: `arm ${e.i}`, a: e.mount, b: e.base, r: r * 1.15 }, { own: e.i, n: `arm ${e.i}`, a: e.base, b: e.elbow, r },
    { own: e.i, n: `sleeve ${e.i}`, a: e.elbow, b: e.tip, r: r * 1.18 }, { own: e.i, n: `scope ${e.i}`, a: e.tip, b: e.tip.map((v, k) => v + e.b[k] * e.len), r: e.lens * 1.1 });
}
solids.push({ n: 'strut', a: [0, 1.545, 0.01], b: [0, J[1] - 0.005, J[2] - 0.04], r: 0.021 }, { n: 'ram', a: [0, 1.52, 0.03], b: [0, J[1] - 0.05, J[2] - 0.06], r: 0.011 },
  { n: 'neck', a: [0, 1.43, 0], b: [0, 1.54, 0], r: 0.027 }, { n: 'fin', a: [0, J[1] + 0.03, J[2] - 0.02], b: [0, J[1] + 0.07, J[2] - 0.1], r: 0.01 });

const fails = [];
for (let i = 0; i < pts.length; i++) for (let k = i + 1; k < pts.length; k++) {
  let m = Infinity;
  for (const A of pts[i]) for (const B of pts[k]) m = Math.min(m, Math.hypot(...sub(A.p, B.p)) - A.r - B.r);
  if (m < 0.002) fails.push(`cables ${i} and ${k} are ${(m * 1000).toFixed(1)} mm apart`);
}
pts.forEach((P, i) => {
  const hit = new Map();
  for (const A of P) {
    if (A.last && A.t > 0.85) continue;
    for (const S of solids) { if (S.own === i) continue; const d = segD(A.p, S.a, S.b) - S.r - A.r; if (d < 0.001) hit.set(S.n, Math.min(hit.get(S.n) ?? 1, d)); }
    const [x, y, z] = A.p, r = A.r;
    if (Math.abs(x) < 0.027 + r && Math.hypot(y - 1.535, z) < 0.034 + r) hit.set('hinge', 0);
    if ((Math.abs(x) / (0.042 + r)) ** 3.4 + (Math.abs(y - J[1]) / (0.05 + r)) ** 3.4 + (Math.abs(z - J[2]) / (0.05 + r)) ** 3.4 < 1) hit.set('junction', 0);
  }
  for (const [n, d] of hit) fails.push(`cable ${i} meets the ${n} (${(d * 1000).toFixed(1)} mm)`);
});
if (fails.length) { console.log(`stalk-cables: ${fails.length} failure(s)\n  ` + fails.join('\n  ')); process.exit(1); }
