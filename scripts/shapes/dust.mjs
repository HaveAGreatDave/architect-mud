// DUST ON THE WIND (gl/dust.js, gl/drift.js) AND THE DUST STRIP'S BOARDS.
//
// What each of these guards has gone wrong once, and none of it throws:
//   1. How far the wind has carried a thing is windRun's, the gust summed over time. The clock times the gusting wind
//      crossed the Reach at 500 m/s until 2026-12-29.
//   2. A streak never outruns the wind, and a pattern fades out before it is moved.
//   3. A calm day has nothing in it, and more wind means more dust.
//   4. A building, water, grass and a city's slabs give none, so none blows through a room.
//   5. A dust devil is rare and never near, and no weed jumps.
//   6. The pass reads depth: a card across the view, or a strip board painted over the finished frame, is the fault
//      David reported.
//
//   node scripts/shapes/dust.mjs
import { readFileSync } from 'node:fs';
import { windGust, windRun } from '../../client/shared/wind-gust.js';
import { KT_MS, TILE_M } from '../../client/shared/world-scale.js';
import { dustNoise, dustPatterns, dustMoves, dustHaze, dustGround, DUST_TUNE } from '../../client/game/js/panels/gl/dust.js';
import { driftInstances, DRIFT_TUNE } from '../../client/game/js/panels/gl/drift.js';
import { blank } from '../lib/blank-scanner.mjs';

const fail = [], ok = [];
const is = (cond, good, bad) => (cond ? ok.push(good) : fail.push(bad));
const T0 = Date.UTC(2026, 11, 30, 20, 0, 0);   // late in the UTC day, where the old fault was worst

// 1: windRun is the integral of windGust
{
  let worst = 0;
  for (const storm of [0, 0.4, 1]) for (let i = 0; i < 2000; i++) {
    const t = T0 + i * 487, h = 40;
    worst = Math.max(worst, Math.abs((windRun(t + h, storm) - windRun(t - h, storm)) / (2 * h / 1000) - windGust(t, storm)));
  }
  is(worst < 0.002, `windRun's slope is the gust (within ${worst.toFixed(5)})`, `windRun does not integrate windGust: ${worst.toFixed(3)} apart`);
}

// 2: the patterns
{
  const W = { kt: 25, dir: 220, storm: 0.3, x: 907.4, y: 1041.2 };
  let share = 0, fastest = 0, jump = 0, prev = null;
  for (let i = 0; i < 4000; i++) {
    const t = T0 + i * 25, P = dustPatterns(t, W);
    share = Math.max(share, Math.abs(P[0].w + P[1].w - 1));
    if (prev) for (let k = 0; k < 2; k++) {
      const a = prev[k], b = P[k];
      if (a.su === b.su && a.sv === b.sv) {
        fastest = Math.max(fastest, (b.run - a.run) / 0.025 / (W.kt * KT_MS * windGust(t, W.storm)));
        if (a.dx !== b.dx || a.ax !== b.ax) fail.push('a pattern turned or moved its pin while it was showing');
      } else jump = Math.max(jump, a.w, b.w);
    }
    prev = P;
  }
  is(share < 1e-9, 'the two patterns always add up to one', `the two patterns' shares miss one by ${share}`);
  is(fastest < 1.02, `a pattern moves at the wind's own speed (${fastest.toFixed(3)} of it)`, `a pattern moves at ${fastest.toFixed(2)} times the wind`);
  is(jump < 0.001, 'a pattern has faded out before it is moved', `a pattern is moved while it is ${(jump * 100).toFixed(1)}% there`);
  // two pages, or a page and its worker, see one picture
  is(JSON.stringify(dustPatterns(T0 + 777, W)) === JSON.stringify(dustPatterns(T0 + 777, W)), 'the patterns are the clock and the wind alone', 'the patterns are not a function of the clock and the wind');
}

// 3: how much, by the wind
is(!dustMoves(3) && !dustMoves(6) && dustMoves(12), 'nothing under a light breeze, something in a fresh one', 'dustMoves starts at the wrong wind');
{
  let last = -1, up = true;
  for (let kt = 0; kt <= 50; kt += 2) { const h = dustHaze(kt); if (h < last) up = false; last = h; }
  is(up && dustHaze(5) === 0 && dustHaze(40) > 0, 'the haze grows with the wind and is none in a calm', 'the haze does not grow with the wind');
}
// the picture the streaks come from: tiles without a seam, and is mostly bare ground
{
  const N = 256, d = dustNoise(N), at = (x, y, k) => d[(((y + N) % N) * N + ((x + N) % N)) * 4 + k];
  let inside = 0, seam = 0, sum = 0;
  for (let i = 0; i < N; i++) {
    for (const k of [0, 1, 2]) { seam += Math.abs(at(0, i, k) - at(-1, i, k)) + Math.abs(at(i, 0, k) - at(i, -1, k)); inside += Math.abs(at(97, i, k) - at(96, i, k)) + Math.abs(at(i, 97, k) - at(i, 96, k)); }
  }
  for (let i = 0; i < d.length; i += 4) sum += d[i];
  const mean = sum / (N * N) / 255;
  is(seam < inside * 2, 'the streaks tile without a seam', `the streaks have a seam: ${seam} across the edge against ${inside} inside`);
  is(mean > 0.05 && mean < 0.3, `${(mean * 100).toFixed(0)}% of the ground has sand on it`, `${(mean * 100).toFixed(0)}% of the ground has sand on it: a sheet, or nothing`);
}

// 4: the ground it comes off
{
  const n = 7, e = (r, g, b, water = 0, grassy = 0, paved = 0) => [r, g, b, water, grassy, 1, paved];
  const LUT = Array.from({ length: n }, () => Array.from({ length: n }, () => e(150, 120, 80)));
  const map = Array.from({ length: n }, () => Array.from({ length: n }, () => ({ biome: 'scrub' })));
  map[3][3] = { biome: 'scrub', bt: 'motel' };
  LUT[0][0] = e(40, 60, 90, 1); map[0][0] = { biome: 'water' };
  LUT[0][6] = e(70, 110, 60, 0, 1); map[0][6] = { biome: 'grass' };
  LUT[6][0] = e(90, 90, 90, 0, 0, 1); map[6][0] = { biome: 'citycore' };
  LUT[6][6] = e(60, 60, 62, 0, 0, 1); map[6][6] = { biome: 'asphalt', road: 1 };
  LUT[3][5] = e(90, 90, 90, 0, 0, 1); map[3][5] = { biome: 'citycore', road: 1, ft: 'dust' };
  const set = { arid: new Set(['scrub']), city: new Set(['citycore']), dirt: [150, 116, 74] };
  const G = dustGround(LUT, map, n, { ...set, drift: () => 1 }), a = (x, y) => Math.max(0, G.src[(y * n + x) * 4 + 3] / 127.5 - 1);
  for (const [what, x, y] of [['a building', 3, 3], ['water', 0, 0], ['grass', 6, 0], ["a city's slab", 0, 6]]) is(a(x, y) === 0, `${what} gives none`, `${what} gives dust: ${a(x, y).toFixed(2)}`);
  for (const [what, x, y] of [['bare ground', 1, 3], ['tarmac beside it', 6, 6], ['a dirt street', 5, 3]]) is(a(x, y) > 0.5, `${what} has it blowing over it`, `${what} has none: ${a(x, y).toFixed(2)}`);
  const quiet = dustGround(LUT, map, n, { ...set, drift: () => 0 });
  is(quiet.most > 0.3 && quiet.most < G.most, 'open country away from a halo has less, not none', 'open country away from a halo is wrong');
}

// 5: weeds and devils
{
  const wind = { dx: 0.64, dy: 0.77, kt: 20 }, F = 9, seen = [];
  let near = Infinity, most = 0, jump = 0, prev = null;
  for (let i = 0; i < 400; i++) {
    const D = driftInstances(907, 1041, { ...wind, run: 5000 + i * 0.1 * wind.kt * KT_MS }, 72000 + i * 0.1, () => 1, 0);
    const now = new Map();
    for (let q = 0; q < D.n; q++) if (D.data[q * F + 2] === 0) now.set(D.data[q * F + 3], [D.data[q * F], D.data[q * F + 1]]);
    if (prev) for (const [s, p] of now) { const o = prev.get(s); if (o) { const m = Math.hypot(p[0] - o[0], p[1] - o[1]) * TILE_M; if (m < 100) jump = Math.max(jump, m / 0.1); } }
    prev = now;
  }
  let face = Infinity;
  for (let i = 0; i < 2000; i++) { const D = driftInstances(907, 1041, { ...wind, run: i * 3 }, 72000, () => 1, 0); for (let q = 0; q < D.n; q++) if (D.data[q * F + 2] === 0) face = Math.min(face, Math.hypot(D.data[q * F] - 907, D.data[q * F + 1] - 1041) * TILE_M); }
  is(face > 1.7, `no weed is drawn nearer than ${face.toFixed(1)} m`, `a weed is drawn ${face.toFixed(1)} m from the eye`);
  is(jump < 14, `a weed rolls at up to ${jump.toFixed(1)} m/s in 20 kt`, `a weed goes at ${jump.toFixed(0)} m/s in 20 kt`);
  // a gust veers the wind 20 degrees: laid along the live direction, everything swings sideways with it
  let swing = 0;
  for (const t of [30000, 52000]) {
    const at = (a) => driftInstances(907, 1041, { dx: Math.sin(a), dy: -Math.cos(a), way: [Math.sin(2.4), -Math.cos(2.4)], kt: 8, run: 5000 }, t, () => 1, 1), A = at(2.4), B = at(2.75);
    for (let q = 0; q < A.n * F; q++) swing = Math.max(swing, Math.abs(A.data[q] - B.data[q]));
  }
  is(swing === 0, 'nothing swings aside as a gust veers', `a weed or a devil swings ${(swing * TILE_M).toFixed(1)} m as a gust veers`);
  for (let i = 0; i < 300; i++) {
    const D = driftInstances(907 + (i % 17) * 3, 1041 + (i % 11) * 5, { dx: 0, dy: 1, kt: 7, run: i * 40 }, i * 283 % 86400, () => 1, 1);
    let n = 0;
    for (let q = 0; q < D.n; q++) if (D.data[q * F + 2] === 2) { n++; near = Math.min(near, Math.hypot(D.data[q * F] - (907 + (i % 17) * 3), D.data[q * F + 1] - (1041 + (i % 11) * 5))); }
    most = Math.max(most, n); seen.push(n);
  }
  const avg = seen.reduce((a, b) => a + b, 0) / seen.length;
  is(near >= DRIFT_TUNE.devilFrom, `no dust devil nearer than ${(near * TILE_M).toFixed(0)} m`, `a dust devil ${(near * TILE_M).toFixed(0)} m off`);
  is(avg > 0.2 && avg < 1.5 && most <= 4, `${avg.toFixed(1)} dust devils in sight on the hottest afternoon, never more than ${most}`, `${avg.toFixed(1)} dust devils in sight, ${most} at most`);
}

// 6: the pass, as it's wired
const src = (p) => readFileSync(p, 'utf8');
const W = blank(src('client/game/js/panels/windshield.js')), D = src('client/game/js/panels/gl/dust.js'), C = src('client/game/js/panels/gl/context.js');
is(!/drawStripMarks/.test(W) && /it\.c\.mark === '[^']*'\) continue;/.test(src('client/game/js/panels/windshield.js')) && /stripBoards\(c, at, rx, ry, wx, wy, stripeA\)/.test(W), "the strip's boards lie in the ground pass", "the dust strip's marks are painted over the frame again");
is(/if \(!d \|\| !depth\) return 0;/.test(C) && /if \(!d \|\| !depth \|\| !depth\.tex/.test(D), 'no depth, no dust', 'the dust draws without a depth to stop at');
is(DUST_TUNE.top <= 0.85, 'dust never hides the whole picture', 'dust can hide the whole picture');
is((D.match(/= groundHeight\(|\+?= ?groundHeight\(/g) || []).length === 1, 'one call to groundHeight (a second is compiled in whole)', 'groundHeight is called more than once in the dust shader');
is(!/\bt \* (?:kt|speed|wind)/.test(blank(src('client/game/js/panels/gl/drift.js'))), 'nothing rides the clock times the wind', 'gl/drift.js multiplies the wind by the clock again');

if (fail.length) { for (const m of fail) console.log('  ✗ ' + m); console.log(`dust: ${fail.length} failed, ${ok.length} passed`); process.exit(1); }
if (process.argv.includes('--verbose')) for (const m of ok) console.log('  ✓ ' + m);
console.log(`dust: ${ok.length} checks passed`);
