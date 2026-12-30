// THE POUND'S CAROUSEL NEVER TOUCHES ITSELF. client/shared/pound-carousel.js packs sixteen cradles onto its loop with a few
// centimetres between them as they pass over the wheels, so a wider car, a shorter pitch or a longer hanger puts one
// cradle through another. This turns the loop through one pitch and checks every pair, and what stands still round it.
//   node scripts/shapes/pound-carousel.mjs
await import('./dom-stub.mjs');
const { CAROUSEL: C, STORED, LOOP_M, HUB_HIGH, HUB_LOW, FRAME_TOP, PIT_FLOOR, RUN, RUN_MS, RUN_OUT_MS, carouselAt, pinAt } = await import('../../client/shared/pound-carousel.js');
const { HOVER_CARS } = await import('../../client/shared/hover-cars.js');
const { standFaces } = await import('../../client/game/js/panels/aircraft3d.js');
const bad = [], fail = (m) => bad.push(m);

// Each stored vehicle's real size, metres.
const size = {};
for (const cls of new Set(STORED.filter(Boolean).map((s) => s.cls))) {
  const b = [[1e9, -1e9], [1e9, -1e9], [1e9, -1e9]];
  for (const f of standFaces(cls, false, '') || []) if (f.role !== 'rotor') for (const p of f.p) for (let k = 0; k < 3; k++) { b[k][0] = Math.min(b[k][0], p[k]); b[k][1] = Math.max(b[k][1], p[k]); }
  const s = (HOVER_CARS[cls]?.lengthM || 4.6) / (b[0][1] - b[0][0]);
  size[cls] = { L: (b[0][1] - b[0][0]) * s, W: (b[1][1] - b[1][0]) * s, H: (b[2][1] - b[2][0]) * s };
  if (!(size[cls].L < C.DEEP * 2 - 0.1)) fail(`${cls} is ${size[cls].L.toFixed(2)} m long and hits its hangers`);
}
if (STORED.length !== C.N) fail(`${STORED.length} rows in STORED for ${C.N} cradles`);

// A cradle from in front: the floor and yoke as one outline, the vehicle as another. The two are at different depths, and
// a yoke only meets a yoke and a car a car or a floor, so floors are in both.
const hx = C.DECK[0] + 0.01, z = -C.HANG;
const yoke = [[-hx, z - 0.12], [hx, z - 0.12], [hx, -0.5], [0, 0.05], [-hx, -0.5]];
// (an empty cradle is checked with the widest there is on it: that's where a run puts somebody's)
const WIDEST = Object.values(size).reduce((a, b) => (b.W > a.W ? b : a));
const load = (v) => { const S = v ? size[v.cls] : WIDEST, w = S ? Math.max(S.W / 2, hx) : hx, h = S ? S.H : 0.1; return [[-w, z - 0.1], [w, z - 0.1], [w, z + h], [-w, z + h]]; };
const gap = (A, B) => {   // along each edge's normal, the widest daylight between two convex outlines (negative: they cross)
  let best = -1e9;
  for (const [P, Q] of [[A, B], [B, A]]) for (let i = 0; i < P.length; i++) {
    const a = P[i], b = P[(i + 1) % P.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
    best = Math.max(best, Math.min(...Q.map((q) => (q[0] - a[0]) * n[0] + (q[1] - a[1]) * n[1])));
  }
  return best;
};
const put = (S, [x, y]) => S.map((p) => [p[0] + x, p[1] + y]);
let least = 1e9, at = '';
for (let s = 0; s < LOOP_M; s += 0.05) for (let i = 0; i < C.N; i++) {
  const p = pinAt(s + i * C.PITCH), j = (i + 1) % C.N;
  for (let k = i + 1; k < C.N; k++) {
    const q = pinAt(s + k * C.PITCH);
    if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 5) continue;
    for (const [n, g] of [['yokes', gap(put(yoke, p), put(yoke, q))], ['loads', gap(put(load(STORED[i]), p), put(load(STORED[k]), q))]]) if (g < least) { least = g; at = `${n} of ${i + 1} and ${k + 1}`; }
  }
  const w = Math.max(...load(STORED[i]).map((v) => Math.abs(v[0])));
  if (Math.abs(p[0]) + w > C.POST - 0.2) fail(`cradle ${i + 1} reaches the posts`);
  if (p[1] - C.HANG - 0.12 < PIT_FLOOR + 0.1) fail(`cradle ${i + 1} is in the pit's floor`);
  if (Math.abs(p[0]) + w > C.PIT[0] - 0.05 && p[1] - C.HANG < 1.6) fail(`cradle ${i + 1} hits the side of the pit`);
}
if (!(least > 0.01)) fail(`the ${at} come within ${least.toFixed(3)} m`);
if (!(C.R - C.ARM + 0.17 < C.R - Math.max(...Object.values(size).map((z) => z.W / 2)))) fail('the chain hangs across the way out');
if (!(HUB_LOW + C.R - C.ARM < -1)) fail('the lower wheels stand out of the yard');
if (!(FRAME_TOP - 0.14 > HUB_HIGH + C.R + 0.2)) fail('the wheels reach the top beams');

// The clock: it never jumps, and every cradle gets its turn at the ramp.
let was = null; const seen = new Set();
for (let t = 0; t < 48000 * 6 * 12; t += 100) {
  const a = carouselAt(t, 0.3);
  if (was) { let d = Math.abs(a.s - was.s); d = Math.min(d, LOOP_M - d); if (d > 0.12) { fail(`the loop jumps ${d.toFixed(2)} m at ${t} ms`); break; } }
  if (!a.moving) for (let k = 0; k < C.N; k++) { const p = pinAt(a.s + k * C.PITCH); if (Math.abs(p[0] + C.R) < 0.02 && Math.abs(p[1] - C.DOCK - C.HANG) < 0.02) seen.add(k); }
  was = a;
}
if (seen.size !== C.N) fail(`only ${seen.size} of ${C.N} cradles ever stop at the yard`);

// A run, started at every moment of the clock: it never jumps, going in, at the top or coming back; its cradle is an empty one
// and starts out of sight; and it stops level with the yard with the vehicle still on it.
for (let j = 0, runs = 0; j < 48000 * 6 * 2; j += 1700, runs++) {
  const run = { t0: 7e6 + j };
  let p = null, k = -1;
  for (let t = run.t0 - 200; t < run.t0 + RUN_MS + 200; t += 50) {
    const a = carouselAt(t, 0.3, run);
    if (p != null) { let d = Math.abs(a.s - p); d = Math.min(d, LOOP_M - d); if (d > 0.22) { fail(`a run jumps ${d.toFixed(2)} m, ${t - run.t0} ms in`); break; } }
    p = a.s;
    if (!a.run) continue;
    if (k < 0) { k = a.run.k; if (STORED[k]) fail('a run is put on a cradle with somebody else on it'); const z = pinAt(a.s + k * C.PITCH)[1] - C.HANG + 1.7; if (z > -0.4) fail(`a run's vehicle starts in sight, ${z.toFixed(2)} m up`); }
    if (a.run.k !== k) fail('a run changes cradles');
    const e = t - run.t0;
    if (e > RUN.RISE && e < RUN_OUT_MS) { const q = pinAt(a.s + k * C.PITCH); if (Math.abs(q[0] + C.R) > 0.01 || Math.abs(q[1] - C.HANG - C.DOCK) > 0.01) fail('a run doesn\'t stop level with the yard'); }
  }
}

if (bad.length) { console.log(`✗ pound-carousel: ${bad.length} problem(s)`); for (const b of new Set(bad)) console.log('   · ' + b); process.exit(1); }
console.log(`✓ pound-carousel: sixteen cradles go round with ${(least * 100).toFixed(1)} cm at the closest (${at})`);
