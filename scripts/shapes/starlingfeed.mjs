// Starlings feeding on the ground (client/game/js/panels/starling-feed.js).
//
// The flock is arithmetic off the clock, so what a player would notice is checkable without a renderer: a bird
// in a flower bed, two birds in one place, a bird that jumps. The shader works out the same sums for itself, and
// only __glStarlingFeed (tools/modelshop/glbench.js) on a real GPU can compare the answers; here its numbers are
// read against the JavaScript's, which is how the two would drift.
import { readFileSync } from 'node:fs';
import { FEED, FEED_GLSL, clearance, findRun, runFor, feedParts, feedPairs, feedSpot, feedRough, feedReach, flockBox, stillRun } from '../../client/game/js/panels/starling-feed.js';
import { BIRD_M_PER_TILE } from '../../client/shared/birds.js';
import { SCARE, SCARE_GLSL, NO_REACH, falseAlarm, flushRange, scareEnd, scareTurn, waryOf } from '../../client/game/js/panels/starling-scare.js';

const MT = BIRD_M_PER_TILE, bad = [];
const ok = (c, why) => { if (!c) bad.push(why); };

// a made-up quarter, sixteen cells to a tile: blocks between lawns, and a round bed in the middle of one
const N = 112, X0 = 900, Y0 = 900, PER = 16;
const blk = new Uint8Array(N * N), w = new Float32Array(N * N).fill(1);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if ((i >> 4) % 3 === 0 || (j >> 4) % 4 === 1 || Math.hypot(i - 40, j - 90) < 4) blk[j * N + i] = 1;
const grid = { d: clearance(blk, N, N), W: N, H: N, per: PER, x0: X0, y0: Y0, w };
const roll = (s) => { const x = Math.sin((s + 1) * 12.9898) * 43758.5453; return x - Math.floor(x); };
const SECS = 120;
const nums = (s) => [...s.matchAll(/(?<![\w.])\d+(?:\.\d+)?/g)].map((m) => +m[0]);

let checked = 0;
for (const n of [12, 30, 120, 400, 1500]) {
  const run = findRun(grid, n, SECS, 903.5, 903.5, roll);
  if (!run) { bad.push(`${n} birds: no run found on ground that holds them`); continue; }
  const P = feedParts(n, 0.37), parts = Array.from({ length: n }, (_, i) => P(i)), A = new Float32Array(n * 7);
  parts.forEach((p, i) => A.set(p, i * 7));
  const reach = feedReach(run), near = [];
  for (const t of [0, 5, 60, SECS - 5]) {
    const at = parts.map((p) => feedSpot(p, run, t));
    const mx = run.x + run.dx * run.V * t, my = run.y + run.dy * run.V * t;
    let off = 0, far = 0, rough = 0;
    at.forEach((a, i) => {
      checked++;
      const ci = Math.floor((a.x - X0) * PER), cj = Math.floor((a.y - Y0) * PER);
      if (!a.hopping && (ci < 0 || cj < 0 || ci >= N || cj >= N || blk[cj * N + ci])) off++;
      if (Math.hypot(a.x - mx, a.y - my) > reach) far++;
      const r = feedRough(A, i, run, t);
      if (!a.hopping) rough = Math.max(rough, Math.hypot(a.x - r[0], a.y - r[1]) * MT);
      if (i < 150 && !a.hopping) near.push(Math.min(...at.map((b, k) => (k === i || b.hopping ? 9 : Math.hypot(a.x - b.x, a.y - b.y)))) * MT);
      ok(a.z >= run.z - 1e-9, `${n} birds: bird ${i} is under the ground at ${t} s`);
    });
    ok(!off, `${n} birds: ${off} of them standing in a blocked cell ${t} s after touchdown`);
    ok(!far, `${n} birds: ${far} of them outside feedReach at ${t} s, so the flock's bound would cut them off`);
    ok(rough < 1.2, `${n} birds: feedRough is ${rough.toFixed(2)} m from the bird, so the wrong ones get the close-up model`);
  }
  near.sort((a, b) => a - b);
  // a starling is 0.22 m long; at the tightest packing a few touch, and that's as close as it may get
  const p5 = near[Math.floor(near.length * 0.05)];
  ok(p5 > 0.16, `${n} birds: one in twenty is within ${p5.toFixed(2)} m of its neighbour, so they stand in each other`);
  // nobody jumps: a walk is a walk, and the hop to the front is a flight
  let walk = 0, hop = 0;
  for (let i = 0; i < Math.min(n, 40); i++) {
    let o = null;
    for (let t = 0; t < SECS; t += 0.05) {
      const a = feedSpot(parts[i], run, t);
      if (o) { const v = Math.hypot(a.x - o.x, a.y - o.y) * MT / 0.05; if (a.hopping || o.hopping) hop = Math.max(hop, v); else walk = Math.max(walk, v); }
      o = a;
    }
  }
  ok(walk < 0.9, `${n} birds: one covers ${walk.toFixed(2)} m/s on foot`);
  ok(hop < 14, `${n} birds: one goes to the front at ${hop.toFixed(1)} m/s`);
  // the same bird stands in the same place when the flock is a few birds bigger
  ok(runFor(run, n).L === run.L, `${n} birds: runFor changes a run it was given the same number for`);
}

// squabbles: always two of them, face to face, near enough to mean it and never through each other
let spats = 0;
for (const n of [30, 200]) {
  const run = findRun(grid, n, SECS, 903.5, 903.5, roll), part = feedParts(n, 0.37), A = new Float32Array(n * 7);
  for (let i = 0; i < n; i++) A.set(part(i), i * 7);
  const pairs = feedPairs(A, n, run), P = (i) => A.subarray(i * 7, i * 7 + 7);
  const paired = [...pairs].filter((x) => x !== 0).length;
  ok(paired % 2 === 0 && paired > n * 0.2, `${n} birds: ${paired} of them have a neighbour to squabble with`);
  // who each one's other half is: the bird on the same clock at the same distance, facing back at it
  const other = Array.from(pairs, (v, i) => { let b = -1, bd = 1e9; if (v) for (let j = 0; j < n; j++) { const a = Math.abs(v), c = Math.abs(pairs[j]); if (j === i || !c || a >> 18 !== c >> 18 || (a >> 7 & 31) !== (c >> 7 & 31) || (a % 128 + 64) % 128 !== c % 128) continue; const d = Math.hypot(A[i * 7] - A[j * 7], A[i * 7 + 1] - A[j * 7 + 1]); if (d < bd) { bd = d; b = j; } } return b; });
  let alone = 0, both = 0, hit = 9, meet = 9, fast = 0, longest = 0;
  const was = [];
  for (let t = 0; t < SECS; t += 0.05) {
    const at = Array.from({ length: n }, (_, i) => feedSpot(P(i), run, t, 0, pairs[i]));
    for (let i = 0; i < n; i++) {
      const a = at[i], b = at[other[i]];
      if (!(a.gait.spat > 0.9)) continue;
      const d = b ? Math.hypot(a.x - b.x, a.y - b.y) * MT : 9;
      if (!b || !(b.gait.spat > 0.5)) alone++; else { both++; hit = Math.min(hit, d); }
      if (a.gait.up > 0) meet = Math.min(meet, d);
    }
    at.forEach((a, i) => {
      if (was[i] && (a.gait.spat > 0 || was[i].gait.spat > 0) && !a.hopping && !was[i].hopping) fast = Math.max(fast, Math.hypot(a.x - was[i].x, a.y - was[i].y) * MT / 0.05);
      longest = Math.max(longest, a.gait.up * MT);
      was[i] = a;
    });
  }
  spats += both / 2 * 0.05 / (FEED.spatS - 0.5);
  ok(both > 0, `${n} birds: nobody squabbled in ${SECS} s`);
  ok(alone < both * 0.03, `${n} birds: a squabbling bird had nobody to squabble with ${alone} times in ${alone + both}`);
  ok(hit > 0.14 && meet < 0.45, `${n} birds: two squabbling came within ${hit.toFixed(2)} m, and leapt at ${meet.toFixed(2)}`);
  ok(fast < 4.5 && longest < 0.4, `${n} birds: one squabbling goes ${fast.toFixed(1)} m/s and leaps ${longest.toFixed(2)} m`);
}

// a scare: nearest first, everybody back, and long enough up to be worth it
const S = { since: 0, reach: NO_REACH, back: SCARE.air[0], spread: 2, settle: SCARE.settle };
let before = -1;
for (let d = 0; d <= 60 / MT; d += 1 / MT) {
  const g = scareTurn(S, d, 0.4);
  ok(g.go >= before, `a bird ${(d * MT).toFixed(0)} m off goes before one nearer`); before = g.go;
  for (const r of [0, 0.5, 1]) {
    const T = scareTurn(S, d, r);
    ok(T.home - T.go >= SCARE.minAir, 'a bird comes back before it has properly gone');
    ok(T.go <= SCARE.latest + SCARE.jitter, 'a bird is still sitting there after everybody else went');
    const end = scareTurn({ ...S, since: scareEnd(S) + 0.01 }, d, r);
    ok(!end.up && end.landing === 0 && end.heads === 0, 'scareEnd comes before the last bird has settled');
    let o = null;
    for (let s = 0; s < scareEnd(S) + 1; s += 0.1) { const h = scareTurn({ ...S, since: s }, d, r).heads; if (o !== null) ok(Math.abs(h - o) < 0.75, 'a head comes up in one frame'); o = h; }
  }
}
ok(scareTurn({ ...S, since: 3, reach: 0.5 }, 1, 0.2).up === false, 'a bird out of reach of a small fright went with it');
ok(flushRange(0, 0.5) < flushRange(1.5, 0.5) && flushRange(1.5, 0.5) < flushRange(4, 0.5), 'running at them gets no more of a rise than standing still');
ok(waryOf(0, 1) === 1 && waryOf(3, 1) === 0, 'a bird is as uneasy about somebody far off as somebody at its feet');
// the ones nothing caused: some, not constant, the same for everybody, over before they leave, and one runs through in order
let on = 0, all = 0, flips = 0;
for (let k = 0; k < 60; k++) {
  let o = null;
  for (let t = 0; t < SECS; t += 0.25) {
    const F = falseAlarm(k * 0.377, t, SECS, 0.4, 2);
    all++; if (F && F.since < F.back) on++;
    if (F && o && F.since > 0.25 && Math.abs(F.since - o.since - 0.25) > 1e-6) flips++;
    if (F) ok(t - F.since + scareEnd(F) <= SECS, 'a false alarm is still going when the flock leaves');
    o = F;
  }
}
ok(on / all > 0.02 && on / all < 0.2, `a flock is up on a false alarm ${(on / all * 100).toFixed(0)}% of the time`);
ok(!flips, `${flips} false alarms were cut into halfway by another`);
for (const [k, v] of [['ripple', SCARE.ripple / MT], ['latest', SCARE.latest], ['jitter', SCARE.jitter], ['minAir', SCARE.minAir], ['hold', SCARE.hold]]) ok(nums(SCARE_GLSL).some((x) => Math.abs(x - v) < 1e-6), `the shader's fright has no ${k} (${v})`);

ok(findRun(grid, 6000, SECS, 903.5, 903.5, roll) === null, 'six thousand birds were given a run on ground that cannot hold them');
ok(flockBox(100, 0.9).W * 2 > flockBox(100, 0.9).L, 'a feeding flock is deeper than it is wide');
const st = stillRun(903, 903, 30, 0.2);
ok(st.V === 0, 'a flock with nowhere to go still goes somewhere');

// the shader's copy: every constant the JavaScript's sums use that isn't handed over from FEED
const src = readFileSync(new URL('../../client/game/js/panels/starling-feed.js', import.meta.url), 'utf8');
const js = src.slice(0, src.indexOf('export const FEED_GLSL'));
const line = (s, re, what) => { const m = s.match(re); if (!m) bad.push(`can't find ${what}`); return m ? nums(m[1]) : []; };
const same = (a, b, what) => ok(a.join() === b.join(), `${what}: the JavaScript has ${a.join(', ')} and the shader ${b.join(', ')}`);
same(line(js, /const hash = [^]*?frac\(Math\.sin\((.*)\) \* 2 - 1\)/, 'hash').filter((x) => x !== 64), line(FEED_GLSL, /float feedHash.*?fract\(sin\((.*)\) \* 2\.0 - 1\.0\)/, 'feedHash').filter((x) => x !== 64), 'the hash');
same(line(js, /const b = P\[1\] \* run\.W \* \((.*?)Math/, 'the front of the flock'), line(FEED_GLSL, /float b = F0\.y \* uFeedB\.y \* \((.*?)sin/, "the shader's front"), 'how the flock narrows');
ok(FEED_GLSL.includes('smoothstep(0.2, 0.7, b * b)') && js.includes('sstep(0.2, 0.7, b * b)'), 'the probe differs between the two copies');
ok(FEED.walk > 0 && FEED.walk < 1, 'a bout is all walking or none');

if (bad.length) { console.error(`✗ starlingfeed: ${bad.length} wrong\n  ` + bad.slice(0, 20).join('\n  ')); process.exit(1); }
console.log(`✓ starlingfeed: ${checked} places across flocks of 12 to 1,500, all on clear ground, spaced, reached on foot or by a hop; about ${Math.round(spats)} squabbles, two to each; a fright takes the nearest first and brings them all back; the shader's numbers match.`);
