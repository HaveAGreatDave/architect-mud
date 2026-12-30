// WAYS OF STANDING (client/game/js/panels/actor-stand.js): how each person's stood under a standing clip, held to what was
// measured on people (the papers are named at the top of that file and in docs/reference/bibliography.md):
//
//   - on one leg for about 37% of the time in women and 14% in men, about even the rest, and either leg as often;
//   - the heels 17 cm apart and the feet 14 degrees open on average, and people unlike each other;
//   - a stance held 199 s on average, and all of it a function of the id and the clock;
//   - under every clip it goes under: the leg with the weight on it straight or near it, the other never straighter in a
//     one-legged stance, both soles on the floor, the shoulders tipped against the hips, the head over the feet, and
//     hands on the hips still on them;
//   - changing stance, a foot on the floor doesn't slide, one is always down, and the hips don't lurch.
//
//   node scripts/shapes/actor-stand.mjs [--report]
import { actorSkinAt, actorStand, ACTOR_IDLES, ACTOR_ROOM_CLIPS, ACTOR_CLIPS } from '../../client/game/js/panels/actor3d.js';
import { STAND, STANCES, STAND_CLIPS, STEADY, standAttitude } from '../../client/game/js/panels/actor-stand.js';
import { MOMENT_STEPS } from '../../client/game/js/panels/actor-moments.js';
import { FIGURE_BONES, figureSole, buildFigure } from '../../client/game/js/panels/figure.js';

const fail = [], REPORT = process.argv.includes('--report'), DEG = Math.PI / 180, B = {}, REST = {};
FIGURE_BONES.forEach(([n, p, at], i) => { B[n] = i; REST[n] = p < 0 ? at : at.map((v, k) => v + REST[FIGURE_BONES[p][0]][k]); });
const SOLE = figureSole(), SIDES = ['L', 'R'], T0 = 1.8e9, check = (ok, msg) => { if (!ok && fail.length < 40) fail.push(msg); };
const at = (S, b, p) => { const m = S[B[b]]; return [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]); };
// a sole's lowest point, its heel and the way it points
function footOf(S, s) {
  const x = REST['foot' + s][0], heel = at(S, 'foot' + s, [x, 0, REST['foot' + s][2] - 0.04]), ball = at(S, 'toe' + s, REST['toe' + s]);
  return { low: Math.min(...SOLE.map(([z, y]) => at(S, (z > REST.toeL[2] ? 'toe' : 'foot') + s, [x, y, z])[1])), heel, ball, head: Math.atan2(ball[0] - heel[0], ball[2] - heel[2]) / DEG };
}
const pose = (clip, p, A) => { let P; const S = actorSkinAt(clip, p, A ? { post: (q) => { actorStand(q, A, clip); P = q; } } : { post: (q) => { P = q; } }); return { S, P }; };
const REF = (() => { const { S } = pose('idle', 0); return Math.min(footOf(S, 'L').low, footOf(S, 'R').low); })();

// ── who stands how ──
const N = 1500, gaps = [], opens = [], says = [];
for (const [male, want, off] of [[false, 0.37, 0.05], [true, 0.14, 0.04]]) {
  let one = 0, left = 0, n = 0;
  for (let i = 0; i < N; i++) for (let k = 0; k < 4; k++) {
    const A = standAttitude(`npc_${i}`, T0 + k * 4000, { male });
    n++; if (STANCES[A.name].one) one++; if (A.side === 'L') left++;
  }
  says.push(`${male ? 'men' : 'women'} on one leg ${(100 * one / n).toFixed(0)}%`);
  check(Math.abs(one / n - want) < off, `${male ? 'men' : 'women'} are on one leg ${(100 * one / n).toFixed(0)}% of the time (measured: ${want * 100}%)`);
  check(Math.abs(left / n - 0.5) < 0.04, `the weight's on the left leg ${(100 * left / n).toFixed(0)}% of the time`);
}
let held = 0;
const seen = new Set();
for (let i = 0; i < 200; i++) {
  const id = `p${i}`, o = { male: i % 2 === 1 }, A = standAttitude(id, T0, o), mine = new Set();
  check(JSON.stringify(A) === JSON.stringify(standAttitude(id, T0, o)), `${id}: not the same twice at one moment`);
  let shifts = 0, last = null;
  for (let t = 0; t < 3600; t += 5) { const q = standAttitude(id, T0 + t, o); mine.add(q.name); const k = q.name + q.side; if (last && last !== k) { shifts++; check(last.slice(-1) !== q.side, `${id}: changed stance without changing legs`); } last = k; }
  held += shifts;
  check(mine.size === 3, `${id}: ${mine.size} stances in an hour, not three`);
  seen.add(`${A.name}${A.side}${A.width.toFixed(2)}${A.slack.toFixed(1)}`);
  const { S } = pose('idle', 0.1, { ...A, was: null, u: 1, fidget: 0 }), L = footOf(S, 'L'), R = footOf(S, 'R');
  gaps.push(Math.hypot(L.heel[0] - R.heel[0], 0)); opens.push(L.head - R.head);
}
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length, sd = (a) => Math.sqrt(mean(a.map((x) => (x - mean(a)) ** 2)));
const secs = 200 * 3600 / held;
says.push(`heels ${(mean(gaps) * 100).toFixed(0)} cm apart (±${(sd(gaps) * 100).toFixed(0)})`, `feet ${mean(opens).toFixed(0)}° open`, `a stance held ${secs.toFixed(0)} s`);
check(Math.abs(mean(gaps) - 0.17) < 0.03, `heels ${(mean(gaps) * 100).toFixed(1)} cm apart on average (measured: 17)`);
check(sd(gaps) > 0.02, `everybody's heels are as far apart as each other's (${(sd(gaps) * 1000).toFixed(0)} mm)`);
check(Math.abs(mean(opens) - 14) < 5, `the feet are ${mean(opens).toFixed(0)} degrees open on average (measured: 14)`);
check(secs > 150 && secs < 250, `a stance is held ${secs.toFixed(0)} s on average (measured: 199)`);
check(seen.size > 190, `only ${seen.size} of 200 people stand unlike each other`);

// ── under every clip ──
const ALL = new Set([...ACTOR_CLIPS, ...ACTOR_ROOM_CLIPS].map((c) => c.name)), 
  // (not the moments that take a step or crouch, whose feet are meant to leave the stance: actor-moments.mjs holds those)
  CLIPS = [...ALL].filter((c) => STAND_CLIPS.test(c) && !(c.startsWith('mo.') && MOMENT_STEPS[c.slice(3).split('.')[0]]));
for (const [a, b] of Object.entries(STEADY)) check(ALL.has(a) && ALL.has(b) && STAND_CLIPS.test(b), `STEADY: ${a} is played as ${b}, which isn't a clip a stance goes under`);
const listed = new Set(['stand', 'cool', 'cold', 'warm', 'hot'].flatMap((k) => ACTOR_IDLES[k]).map((e) => e[0]).map((c) => STEADY[c] || c));
if (REPORT) says.push(`not under: ${[...listed].filter((c) => !STAND_CLIPS.test(c)).join(', ')}`);
says.push(`${CLIPS.length} clips, ${[...listed].filter((c) => STAND_CLIPS.test(c)).length} of ${listed.size} standing idles`);
let worstLoaded = 0, poses = 0;
for (const clip of CLIPS) for (const name of Object.keys(STANCES)) for (const side of SIDES) for (const p of [0.13, 0.62]) {
  const A = { name, side, was: null, u: 1, fidget: 0, t: T0 + p * 50, width: p < 0.5 ? 0.82 : 1.2, turn: p < 0.5 ? 5 : -4, slack: p < 0.5 ? 1.25 : 0.35, ph: 1 }, sg = side === 'L' ? 1 : -1, one = STANCES[name].one;
  const { S, P } = pose(clip, p, A), what = `${clip}, ${name} ${side}`;
  poses++;
  if (S.some((m) => m.some((v) => !Number.isFinite(v)))) { check(false, `${what}: a NaN`); continue; }
  const knee = (s) => P.r[B['shin' + s] * 3] / DEG, on = knee(side), off = knee(side === 'L' ? 'R' : 'L');
  worstLoaded = Math.max(worstLoaded, on);
  check(on > -0.5 && on < 9, `${what}: the leg they're on is bent ${on.toFixed(0)} degrees`);
  if (one) check(off > on + 4, `${what}: the free knee is as straight as the one they're on (${off.toFixed(0)}, ${on.toFixed(0)})`);
  const F = { L: footOf(S, 'L'), R: footOf(S, 'R') };
  for (const s of SIDES) check(Math.abs(F[s].low - REF) < 0.004, `${what}: foot ${s} ${((F[s].low - REF) * 1000).toFixed(0)} mm off the floor`);
  // the hips and the shoulders each as a line from right to left: up at the lead side below, down at it above
  const line = (b, x, y) => { const l = at(S, b, [x, y, 0]), r = at(S, b, [-x, y, 0]); return Math.atan2(l[1] - r[1], l[0] - r[0]) / DEG * sg; }, hips = line('pelvis', 0.1, 0.95), sh = line('chest', 0.17, 1.4);
  if (one) { check(hips > 3 && hips < 10, `${what}: the hips tip ${hips.toFixed(1)} degrees`); if (/^idle(Mocap)?B?$/.test(clip)) check(sh < -1, `${what}: the shoulders aren't tipped against the hips (${sh.toFixed(1)})`); }
  const hd = at(S, 'head', [0, 1.65, 0.02]), out = Math.max(F.L.heel[0], F.L.ball[0]) + 0.03, inn = Math.min(F.R.heel[0], F.R.ball[0]) - 0.03;
  check(hd[0] < out && hd[0] > inn, `${what}: the head is out past the feet`);
}

// ── a hand on the hip, in a pocket or behind the back, on the figure itself: no further off the body than the clip has it ──
const OFF = 0.013;
let gapMost = 0;
for (const build of ['average', 'woman']) {
  const F = buildFigure({ cut: 'tee', sculpt: true, head: 1, build, weight: 0.5, mass: 0.5, level: 'hd' }), body = [], palm = { L: [], R: [] };
  for (let v = 0; v < F.nv; v++) {
    let b = 0, w = -1;
    for (let k = 0; k < 4; k++) if (F.W[v * 4 + k] > w) { w = F.W[v * 4 + k]; b = F.B[v * 4 + k]; }
    if (b === B.handL) palm.L.push(v); else if (b === B.handR) palm.R.push(v);
    else if ([B.pelvis, B.spine, B.chest, B.thighL, B.thighR].includes(b) && F.P[v * 3 + 1] > 0.78 && F.P[v * 3 + 1] < 1.25 && Math.abs(F.P[v * 3]) > 0.04) body.push(v);
  }
  const put = (S, v) => { const o = [0, 0, 0]; for (let k = 0; k < 4; k++) { const w = F.W[v * 4 + k], m = w && S[F.B[v * 4 + k]]; if (m) for (let r = 0; r < 3; r++) o[r] += w * (m[r] * F.P[v * 3] + m[4 + r] * F.P[v * 3 + 1] + m[8 + r] * F.P[v * 3 + 2] + m[12 + r]); } return o; };
  const gap = (S, s) => { const T = body.map((v) => put(S, v)); let g = 9; for (const v of palm[s]) { const p = put(S, v); for (const q of T) g = Math.min(g, (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2); } return Math.sqrt(g); };
  for (const [clip, sides] of [['idleHip', ['L']], ['idleHipR', ['R']], ['idleHips', SIDES], ['idlePockets', SIDES], ['idleBehind', SIDES]]) {
    const own = pose(clip, 0.2).S.map((m) => Float64Array.from(m)), was = Object.fromEntries(sides.map((s) => [s, gap(own, s)]));
    for (const name of Object.keys(STANCES)) for (const side of SIDES) {
      const { S } = pose(clip, 0.2, { name, side, was: null, u: 1, fidget: 0, t: 0, width: 1, turn: 0, slack: 1, ph: 0 });
      for (const s of sides) { const d = gap(S, s) - was[s]; gapMost = Math.max(gapMost, d); check(d < OFF, `${clip}, ${name} ${side}, ${build}: hand ${s} hangs ${(d * 1000).toFixed(0)} mm further off the body than the clip has it`); }
    }
  }
}
says.push(`a hand on the hip at most ${(gapMost * 1000).toFixed(0)} mm further off it than its clip has it`);

// ── changing from one to the next ──
const FPS = 60;
let fast = 0, slid = 0;
for (const [i, a] of Object.keys(STANCES).entries()) for (const [j, b] of Object.keys(STANCES).entries()) {
  const base = { ph: i + j, width: 1, turn: 0, slack: 1, fidget: 0 }, clip = (i + j) % 2 ? 'idle' : 'idleMocap', what = `${a} to ${b}`;
  let prev = null;
  for (let f = -6; f <= STAND.step * FPS + 6; f++) {
    const t = f / FPS, u = Math.max(0, Math.min(1, t / STAND.step)), A = f < 0 ? { ...base, name: a, side: 'L', was: null, u: 1 } : { ...base, name: b, side: 'R', was: u < 1 ? { name: a, side: 'L' } : null, u };
    const { S, P } = pose(clip, 0.2 + t / 10, { ...A, t: 100 + t }), q = { L: footOf(S, 'L'), R: footOf(S, 'R'), hips: at(S, 'pelvis', REST.pelvis), r: P.r.slice() };
    check(Math.min(q.L.low, q.R.low) - REF < 0.006, `${what}: both feet off the floor`);
    if (prev) {
      const v = Math.hypot(...q.hips.map((x, k) => x - prev.hips[k])) * FPS;
      fast = Math.max(fast, v); check(v < 0.45, `${what}: the hips cross at ${v.toFixed(2)} m/s`);
      for (const s of SIDES) if (q[s].low - REF < 0.005 && prev[s].low - REF < 0.005) for (const k of ['heel', 'ball']) { const d = Math.hypot(q[s][k][0] - prev[s][k][0], q[s][k][2] - prev[s][k][2]) * FPS; slid = Math.max(slid, d); check(d < 0.12, `${what}: foot ${s} slides ${d.toFixed(2)} m/s`); }
      for (const bone of ['thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR', 'uarmL', 'uarmR', 'chest', 'head']) for (let k = 0; k < 3; k++) { const d = Math.abs(q.r[B[bone] * 3 + k] - prev.r[B[bone] * 3 + k]); check(d < 0.12, `${what}: ${bone} snaps ${(d / DEG).toFixed(0)} degrees in a frame`); }
    }
    prev = q;
  }
}
says.push(`changing over, the hips at most ${fast.toFixed(2)} m/s and a planted foot ${slid.toFixed(2)}`);

if (REPORT) console.log(says.join('\n') + `\nthe standing knee at most ${worstLoaded.toFixed(1)} degrees over ${poses} poses`);
if (fail.length) { console.log(`actor-stand: ${fail.length} problem(s)\n  ` + [...new Set(fail)].join('\n  ')); process.exit(1); }
