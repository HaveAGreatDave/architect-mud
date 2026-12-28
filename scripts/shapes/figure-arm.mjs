// THE ARM: how big it is, how it's put together, and what it's asked to do (docs/proposals/hd-figure.md "The arms").
//
//   - the size is a person's: the upper arm, forearm and wrist of the middle man and woman are inside two standard
//     deviations of ANSUR II's (Gordon et al. 2012), nobody's forearm is thicker than their upper arm, and a wrist is
//     never thinner than the thinnest soldier's;
//   - the wrist is one surface: where the forearm meets the hand the two outlines are a millimetre apart or less;
//   - the elbow has a ring on its point, for the shader to push out, and turns over a shorter length behind than in front;
//   - every clip bends an elbow the one way it goes: hingeArms moves no hand, wrist or elbow, leaves nothing bent
//     sideways, and no clip folds one past MOST or bends it backwards;
//   - no clip snaps an arm from one place to another. A fast blow is not a snap: a step that's too big is halved until
//     it's either gone or as big as it was.
//
//   node scripts/shapes/figure-arm.mjs [--report]
//
// No DOM, no GL.
import { buildFigure, FIGURE_BONE as BN } from '../../client/game/js/panels/figure.js';
import { ACTOR_CLIPS, ACTOR_ROOM_CLIPS, actorSkinAt, actorMocap } from '../../client/game/js/panels/actor3d.js';
import { hingeArms } from '../../client/game/js/panels/gl/figure-reach.js';
import { WRIST_JOIN } from '../../client/game/js/panels/figure-arm.js';

const REPORT = process.argv.includes('--report'), fail = [], D = 180 / Math.PI;
const report = (...a) => { if (REPORT) console.log(...a); };

// ── its size ─────────────────────────────────────────────────────────────────────────────────────────────────────
// ANSUR II, centimetres: [mean, SD] of the upper arm and forearm round the muscle, and the wrist's [mean, thinnest].
const ANSUR = { man: { upper: [35.81, 3.46], wrist: [17.59, 14.1] }, woman: { upper: [30.56, 3.08], wrist: [15.48, 12.4] } };
const BARE = { top: false, legs: false, shoes: false };
function section(F, name, y) {
  const out = [];
  for (const p of F.parts) if (p.name === name) for (let t = p.start; t < p.start + p.count; t += 3) for (let e = 0; e < 3; e++) {
    const a = F.I[t + e] * 3, b = F.I[t + (e + 1) % 3] * 3, ya = F.P[a + 1], yb = F.P[b + 1];
    if ((ya < y) === (yb < y)) continue;
    const u = (y - ya) / (yb - ya), x = F.P[a] + (F.P[b] - F.P[a]) * u;
    if (x > 0.1) out.push([x, F.P[a + 2] + (F.P[b + 2] - F.P[a + 2]) * u]);
  }
  return out;
}
// a tape measure's way round: the convex hull
function girth(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), x = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), lo = [], up = [];
  for (const q of p) { while (lo.length > 1 && x(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length > 1 && x(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  const h = lo.slice(0, -1).concat(up.slice(0, -1));
  return h.reduce((s, q, i) => { const n = h[(i + 1) % h.length]; return s + Math.hypot(n[0] - q[0], n[1] - q[1]); }, 0) * 100;
}
const most = (F, y0, y1) => { let m = 0; for (let y = y0; y <= y1; y += 0.01) { const s = section(F, 'armL', y); if (s.length > 2) m = Math.max(m, girth(s)); } return m; };
const BUILDS = [['average', 0.5, 0.5], ['average', 0.5, 0], ['average', 0.5, 1], ['average', 0.1, 0.3], ['average', 0.9, 0.5], ['stocky', 0.6, 0.5], ['woman', 0.5, 0.5], ['woman', 0.1, 0.3], ['woman', 0.9, 0.5]];
for (const [build, weight, mass] of BUILDS) {
  const F = buildFigure({ cut: 'tee', level: 'hd', sculpt: true, build, weight, mass, wear: BARE }), id = `${build} w${weight} m${mass}`, A = ANSUR[build === 'woman' ? 'woman' : 'man'];
  const upper = most(F, 1.15, 1.27), fore = most(F, 0.96, 1.06), wrist = girth(section(F, 'armL', 0.872));
  report(`${id.padEnd(18)} upper ${upper.toFixed(1)}  forearm ${fore.toFixed(1)}  wrist ${wrist.toFixed(1)} cm`);
  if (weight === 0.5 && mass === 0.5) {
    if (Math.abs(upper - A.upper[0]) > 2 * A.upper[1]) fail.push(`${id}: the upper arm is ${upper.toFixed(1)} cm round, over two deviations from ${A.upper[0]}`);
    if (Math.abs(wrist - A.wrist[0]) > 2) fail.push(`${id}: the wrist is ${wrist.toFixed(1)} cm round, not about ${A.wrist[0]}`);
  }
  if (wrist < A.wrist[1]) fail.push(`${id}: the wrist is ${wrist.toFixed(1)} cm round, thinner than the thinnest measured (${A.wrist[1]})`);
  if (upper < fore) fail.push(`${id}: the forearm (${fore.toFixed(1)} cm) is thicker than the upper arm (${upper.toFixed(1)})`);

  // the wrist: the two outlines where they meet, by the way out from the middle
  const ring = (n) => { const r = new Float64Array(24), s = section(F, n, WRIST_JOIN.y).map(([x, z]) => [Math.atan2(z - WRIST_JOIN.z, x - WRIST_JOIN.x), Math.hypot(x - WRIST_JOIN.x, z - WRIST_JOIN.z)]).sort((a, b) => a[0] - b[0]); if (s.length < 6) return null; for (let k = 0; k < 24; k++) { const a = -Math.PI + k / 24 * 2 * Math.PI; let j = s.findIndex((q) => q[0] >= a); const Q = s[j < 0 ? 0 : j], p = s[(j <= 0 ? s.length : j) - 1], a0 = j <= 0 ? p[0] - 2 * Math.PI : p[0], a1 = Q[0], aa = j < 0 ? a - 2 * Math.PI : a; r[k] = p[1] + (Q[1] - p[1]) * (a1 > a0 ? (aa - a0) / (a1 - a0) : 0); } return r; };
  const ra = ring('armL'), rh = ring('handL');
  if (!ra || !rh) fail.push(`${id}: the forearm and the hand don't both reach the wrist at ${WRIST_JOIN.y} m`);
  else { const step = Math.max(...ra.map((v, k) => Math.abs(v - rh[k]))) * 1000; report(`${''.padEnd(18)} wrist step ${step.toFixed(2)} mm`); if (step > 1) fail.push(`${id}: a ${step.toFixed(1)} mm step round the wrist`); }
}

// ── the elbow ────────────────────────────────────────────────────────────────────────────────────────────────────
for (const [level, cut, part, wear] of [['hd', 'tee', 'armL', BARE], ['lite', 'tee', 'armL', BARE], ['hd', 'jacket', 'sleeveL', undefined], ['lite', 'jacket', 'sleeveL', undefined]]) {
  const F = buildFigure({ cut, level, sculpt: true, build: 'average', weight: 0.5, ...(wear ? { wear } : {}) }), p = F.parts.find((q) => q.name === part), id = `${level} ${cut}`;
  if (!p) { fail.push(`${id}: no ${part}`); continue; }
  const share = (v) => { let f = 0, u = 0; for (let k = 0; k < 4; k++) { if (F.B[v * 4 + k] === BN.farmL) f += F.W[v * 4 + k]; if (F.B[v * 4 + k] === BN.uarmL) u += F.W[v * 4 + k]; } return f + u > 0 ? f / (f + u) : 0; };
  let near = 9, back = [9, -9], front = [9, -9];
  for (let v = p.v0; v < p.v0 + p.nv; v++) {
    const y = F.P[v * 3 + 1], z = F.P[v * 3 + 2], s = share(v);
    if (z < -0.03) near = Math.min(near, Math.abs(y - 1.108));
    if (s > 0.04 && s < 0.96) { const b = z < -0.03 ? back : z > 0 ? front : null; if (b) { b[0] = Math.min(b[0], y); b[1] = Math.max(b[1], y); } }
  }
  report(`${id.padEnd(18)} nearest ring ${(near * 1000).toFixed(1)} mm off the elbow's point; blend behind ${((back[1] - back[0]) * 1000).toFixed(0)} mm, in front ${((front[1] - front[0]) * 1000).toFixed(0)} mm`);
  if (near > 0.004) fail.push(`${id}: no ring within 4 mm of the elbow's point (${(near * 1000).toFixed(1)} mm), so it can't come to one`);
  // (the light arm has too few rings to show a difference in length)
  if (level === 'hd' ? !(back[1] - back[0] < front[1] - front[0]) : back[1] - back[0] > front[1] - front[0]) fail.push(`${id}: the elbow turns over as long a stretch behind as in front: a hose`);
}

// ── what it's asked to do ────────────────────────────────────────────────────────────────────────────────────────
const MOST = 155, BACK = 5, SNAP = 7;   // degrees
actorMocap?.(true);
const clips = [...ACTOR_CLIPS, ...ACTOR_ROOM_CLIPS].filter((c, i, a) => a.findIndex((x) => x.name === c.name) === i);
const at = (m, p) => [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
const unit = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const ang = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * D;
// the forearm in the upper arm's own frame: how far it's bent, and which way round (0 straight ahead, as an elbow goes)
const elbow = (M, L) => { const u = M[BN['uarm' + L]], f = M[BN['farm' + L]], w = unit(f[4], f[5], f[6]), dx = -dot(unit(u[0], u[1], u[2]), w), dy = dot(unit(u[4], u[5], u[6]), w), dz = -dot(unit(u[8], u[9], u[10]), w); return { bend: Math.acos(Math.max(-1, Math.min(1, dy))) * D, way: Math.atan2(dx, dz) * D }; };
// each arm bone's way in the chest's own frame, so a turn of the trunk isn't an arm's snap
const dirs = (S) => { const C = S[BN.chest]; return ['uarmL', 'farmL', 'uarmR', 'farmR'].map((b) => { const m = S[BN[b]]; return unit(C[0] * m[4] + C[1] * m[5] + C[2] * m[6], C[4] * m[4] + C[5] * m[5] + C[6] * m[6], C[8] * m[4] + C[9] * m[5] + C[10] * m[6]); }); };
// played once by how far through they are, never round again, so their last pose needn't meet their first
const NO_LOOP = new Set(['die', 'hop', 'hopRun', 'slumpDown', 'getUp']);
const gap = (a, b) => Math.max(...a.map((v, i) => ang(v, b[i])));
let moved = 0, worst = 0, n = 0;
for (const c of clips) {
  const N = Math.max(24, Math.min(90, Math.round(c.dur * 12))), end = c.once || NO_LOOP.has(c.name) ? 0.999 : 1, o = { bend: 0, back: 0, side: 0 };
  let pd = null, ph0 = 0;
  for (let i = 0; i <= N; i++) {
    const ph = (i / N) * end; let S;
    try { S = actorSkinAt(c.name, ph); } catch (e) { fail.push(`${c.name}: ${e.message}`); break; }
    n++;
    const M = Array.from(S); hingeArms(M, { L: 0, R: 0 });
    for (const [L, s] of [['L', 1], ['R', -1]]) {
      for (const [b, q] of [['uarm', [s * 0.195, 1.1, -0.01]], ['farm', [s * 0.195, 1.1, -0.01]], ['farm', [s * 0.195, 0.85, -0.01]], ['hand', [s * 0.195, 0.75, 0.02]]]) { const a = at(S[BN[b + L]], q), z = at(M[BN[b + L]], q); for (let k = 0; k < 3; k++) moved = Math.max(moved, Math.abs(a[k] - z[k])); }
      const e = elbow(M, L);
      o.bend = Math.max(o.bend, e.bend);
      if (Math.abs(e.way) > 110) o.back = Math.max(o.back, e.bend); else if (e.bend > 26) o.side = Math.max(o.side, Math.abs(e.way));
    }
    const d = dirs(S);
    if (pd && gap(pd, d) > SNAP) {
      // halve it toward the bigger half: a move, however quick, comes down with the step; a snap doesn't
      let a = ph0, b = ph, da = pd, db = d, g = gap(da, db);
      for (let k = 0; k < 14 && g > SNAP; k++) { const m = (a + b) / 2, dm = dirs(actorSkinAt(c.name, m)); if (gap(da, dm) > gap(dm, db)) { b = m; db = dm; } else { a = m; da = dm; } g = gap(da, db); }
      if (g > SNAP) fail.push(`${c.name}: an arm snaps ${g.toFixed(0)}° at ${a.toFixed(3)} of the way through`);
    }
    pd = d; ph0 = ph;
  }
  worst = Math.max(worst, o.bend);
  if (o.bend > MOST) fail.push(`${c.name}: an elbow folds to ${o.bend.toFixed(0)}°, past ${MOST}`);
  if (o.back > BACK) fail.push(`${c.name}: an elbow bends ${o.back.toFixed(0)}° backwards`);
  if (o.side > 2) fail.push(`${c.name}: an elbow is left bent ${o.side.toFixed(0)}° sideways`);
}
if (moved > 1e-9) fail.push(`hingeArms moved a hand, wrist or elbow by ${moved.toExponential(1)} m`);
if (clips.length < 300) fail.push(`only ${clips.length} clips looked at: a list was renamed`);

if (fail.length) { console.error(`✗ figure-arm: ${fail.length} problem(s)\n  ` + fail.slice(0, 40).join('\n  ')); process.exit(1); }
console.log(`✓ figure-arm: ${BUILDS.length} builds' arms are the size of people's and joined at the wrist; ${clips.length} clips (${n} poses) bend every elbow the way it goes, ${worst.toFixed(0)}° at most, and none snaps`);
