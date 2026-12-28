// THE FITTED BODY (figure.js FIGURE_TUNE.anatomy, figure-body-ref.js and figure-body-ref-woman.js): the torso and
// thighs measured off a man's and a woman's reference mesh by scripts/shapes/body-fit.mjs. The game's
// default body since 2026-12-15; the old one is still there at `anat: 0`.
// The reference mesh isn't in git (tools/mesh-gen/out is ignored), so this checks the committed
// table and what's built from it, not the fit:
//   - every build, at both ends of weight and dressed or bare, builds sound: finite, indexed in range, and its key
//     says it's fitted while the old body's key is untouched
//   - each body's torso follows its own table: half-width below the armpit, and the front (a man's; a woman's
//     front carries her bust), at the average or woman build and middle weight
//   - the man's chest is a man's: 24 to 28 cm front to back at the middle weight (ANSUR II's mean is 25.4). His
//     reference's is a barrel, 32 cm built, which body-fit.mjs takes in (`ribcage`)
//   - the shoulder: the torso stops inside the old arm's deltoid, which caps it (a torso standing out past the arm
//     read as a plate over it). Joined to the arm since 2026-12-25 its skin runs a centimetre further out, along the
//     arm's own surface, so the limit here is 19 cm and not 18; figure-shoulder.mjs measures how far it's over the arm
//   - the seat: the glutes overhang the thigh's back, so the thigh's top doesn't stand out of them as a shelf
//   - no spike under the armpit at any weight: the torso's side doesn't step out from one centimetre to the next
//   - the amount of muscle (`mass`) at 0 and 1 builds sound and keeps the shoulder capped
// The triangle counts are reported here; figure.mjs budgets them.
//   node scripts/shapes/figure-fitted.mjs [--report]
import { buildFigure, figureKey, fittedBody, FIG_PIECE, FIG_SLOT, SCULPT_BUILDS, FIGURE_TUNE } from '../../client/game/js/panels/figure.js';
import { REF_K, REF_TORSO } from '../../client/game/js/panels/figure-body-ref.js';
import { REF_TORSO as REF_TORSO_W } from '../../client/game/js/panels/figure-body-ref-woman.js';

const REPORT = process.argv.includes('--report');
const problems = [];
const report = (...a) => { if (REPORT) console.log(...a); };
const BARE = { top: false, legs: false, shoes: false };

if (!FIGURE_TUNE.anatomy) problems.push('FIGURE_TUNE.anatomy is off by default: the game is drawing the old body');

// Where a body is cut by the height y: a point on every edge the plane crosses, of the triangles `keep` takes. The
// rings are up to 2.4 cm apart, so reading only the vertices near a height finds nothing at most heights.
function cutAt(F, y, t0, count, keep = null) {
  const out = [];
  for (let t = t0; t < t0 + count; t += 3) {
    const q = [F.I[t], F.I[t + 1], F.I[t + 2]];
    if (keep && !q.every(keep)) continue;
    for (let e = 0; e < 3; e++) {
      const a = q[e] * 3, b = q[(e + 1) % 3] * 3, ya = F.P[a + 1], yb = F.P[b + 1];
      if ((ya < y) === (yb < y)) continue;
      const u = (y - ya) / (yb - ya);
      out.push([F.P[a] + (F.P[b] - F.P[a]) * u, F.P[a + 2] + (F.P[b + 2] - F.P[a + 2]) * u]);
    }
  }
  return out;
}
const partCut = (F, name, y) => { const p = F.parts.find((q) => q.name === name); return cutAt(F, y, p.start, p.count); };
const halfWidth = (pts) => pts.reduce((w, p) => Math.max(w, Math.abs(p[0])), 0);

function sound(F, name) {
  for (let i = 0; i < F.P.length; i++) if (!Number.isFinite(F.P[i])) { problems.push(`${name} has a non-finite coordinate`); return; }
  let hi = 0;
  for (let i = 0; i < F.I.length; i++) hi = Math.max(hi, F.I[i]);
  if (hi >= F.nv) problems.push(`${name} indexes past its ${F.nv} vertices`);
  if (F.nv > 65535 && !(F.I instanceof Uint32Array)) problems.push(`${name} has ${F.nv} vertices in a 16-bit index`);
}

// every build, a man's from his table and a woman's from hers
for (const build of Object.keys(SCULPT_BUILDS)) for (const weight of [0, 1]) for (const wear of [null, BARE]) {
  const key = { cut: 'tee', level: 'hd', sculpt: true, build, weight, ...(wear ? { wear } : {}) };
  const A = buildFigure({ ...key, anat: 1 }), name = `${build} w${weight}${wear ? ' bare' : ''}`;
  sound(A, name);
  if (!fittedBody({ ...key, anat: 1 })) problems.push(`${name} isn't fitted`);
  if (!figureKey({ ...key, anat: 1 }).endsWith('|A')) problems.push(`${name}'s fitted key doesn't say so`);
  if (figureKey({ ...key, anat: 0 }).includes('|A')) problems.push(`${name}'s old key changed`);
  report(`${name}: ${A.nt} triangles`);
}
// the amount of muscle (`mass`) at both ends: sound, and the shoulder still capped by the deltoid
for (const build of ['average', 'woman']) for (const mass of [0, 1]) {
  const G = buildFigure({ cut: 'tee', level: 'hd', sculpt: true, build, weight: 0.5, mass, wear: BARE, anat: 1 }), name = `${build} mass ${mass}`;
  sound(G, name);
  const out = (pn, y) => halfWidth(partCut(G, pn, y));
  for (const y of [1.3, 1.35]) { const t = out('torso', y), a = out('armL', y); report(`${name} shoulder at ${y}: torso ${t.toFixed(3)}, arm ${a.toFixed(3)}`); if (a - t < 0.03) problems.push(`${name}: the arm at ${y} m is out to ${a.toFixed(3)}, the torso ${t.toFixed(3)}: the deltoid doesn't cap the shoulder`); }
}
if (figureKey({ cut: 'tee', sculpt: true, mass: 1 }) === figureKey({ cut: 'tee', sculpt: true })) problems.push("the key doesn't carry mass");
for (const build of ['average', 'woman']) for (const cut of ['coat', 'jacket', 'long']) sound(buildFigure({ cut, level: 'hd', sculpt: true, build, weight: 0.5, anat: 1 }), `${build} ${cut} dressed`);

// Each body against its own table and the shape checks, at its own build
for (const [build, TABLE, who] of [['average', REF_TORSO, 'man'], ['woman', REF_TORSO_W, 'woman']]) {
const F = buildFigure({ cut: 'tee', level: 'hd', sculpt: true, build, weight: 0.5, wear: BARE, anat: 1 });
const rowAt = (y) => TABLE.reduce((m, r) => (Math.abs(r[0] - y) < Math.abs(m[0] - y) ? r : m));
const tableOf = (y) => {
  const r = rowAt(y);
  let w = 0, f = -1;
  for (let k = 0; k < REF_K; k++) { const a = (k / REF_K) * 2 * Math.PI, t = r[2 + k]; w = Math.max(w, t * Math.cos(a)); f = Math.max(f, r[1] + t * Math.sin(a)); }
  return { w, f };
};
const builtOf = (y, piece) => {
  const pts = cutAt(F, y, 0, F.I.length, (v) => F.S[v] === FIG_SLOT.skin && F.A[v] === piece);
  return { w: halfWidth(pts), f: pts.reduce((m, p) => Math.max(m, p[1]), -1) };
};
// a part's outside at a height (the parts list names each loft)
const partOf = (name, y) => halfWidth(partCut(F, name, y));
for (const y of [0.95, 1.05, 1.15, 1.25]) {
  const T = tableOf(y), B = builtOf(y, FIG_PIECE.torso);
  report(`${who} torso at ${y}: half-width ${B.w.toFixed(3)} (table ${T.w.toFixed(3)}), front ${B.f.toFixed(3)} (table ${T.f.toFixed(3)})`);
  if (y < 1.2 && Math.abs(B.w - T.w) > 0.015) problems.push(`the ${who}'s torso at ${y} m is ${B.w.toFixed(3)} wide, the table ${T.w.toFixed(3)}`);
  if ((who === 'man' || y < 1.1) && Math.abs(B.f - T.f) > 0.015) problems.push(`the ${who}'s torso's front at ${y} m is at ${B.f.toFixed(3)}, the table ${T.f.toFixed(3)}`);
}
// the chest's depth, at the nipple
if (who === 'man') {
  const z = partCut(F, 'torso', 1.285).map((p) => p[1]), d = Math.max(...z) - Math.min(...z);
  report(`man chest depth: ${(d * 100).toFixed(1)} cm`);
  if (d < 0.24 || d > 0.28) problems.push(`the man's chest is ${(d * 100).toFixed(1)} cm front to back: a man's is about 25 (body-fit.mjs ribcage)`);
}
// the shoulder (figure.js SHOULDER_PLANE): the torso inside the arm from the armpit to the deltoid's top
for (const y of [1.3, 1.35, 1.4]) {
  const T = builtOf(y, FIG_PIECE.torso), A = { w: partOf('armL', y) };
  report(`${who} shoulder at ${y}: torso out to ${T.w.toFixed(3)}, arm to ${A.w.toFixed(3)}`);
  if (T.w > 0.19) problems.push(`the ${who}'s torso stands out to ${T.w.toFixed(3)} at ${y} m: past the shoulder's plane, over the arm`);
  if (A.w > 0 && A.w - T.w < 0.03) problems.push(`the ${who}'s arm at ${y} m is out to ${A.w.toFixed(3)}, the torso ${T.w.toFixed(3)}: the deltoid doesn't cap the shoulder`);
}
// the seat: the glutes' back behind the thigh's, a little off the middle (x 0.05), from the fold up
{
  const backOf = (name, y) => partCut(F, name, y).reduce((b, p) => (Math.abs(p[0] - 0.05) > 0.012 ? b : Math.max(b, -p[1])), 0);
  for (const y of [0.85, 0.87]) {
    const t = backOf('torso', y), l = backOf('legL', y);
    report(`${who} seat at ${y}: glutes back to ${t.toFixed(3)}, thigh ${l.toFixed(3)}`);
    if (t > 0 && l > t + 0.002) problems.push(`the ${who}'s thigh's back stands ${((l - t) * 100).toFixed(1)} cm out of the glutes at ${y} m: a shelf under the seat`);
  }
}
// the armpit: the reference's slices there carried slivers of the arm, which stood out as spikes
for (const weight of [0, 0.5, 1]) {
  const G = buildFigure({ cut: 'tee', level: 'hd', sculpt: true, build, weight, wear: BARE, anat: 1 });
  let last = null;
  for (let y = 1.15; y < 1.38; y += 0.01) {
    const w = halfWidth(partCut(G, 'torso', y));
    if (last !== null && w - last > 0.0125) problems.push(`the ${who} at weight ${weight}: the torso's side steps out ${((w - last) * 100).toFixed(1)} cm at ${y.toFixed(2)} m, a spike under the armpit`);
    last = w;
  }
}
report(`${who}, bare: ${F.nt} triangles`);
}

if (problems.length) { console.log(`✗ figure-fitted — ${problems.length} problem(s):`); for (const p of problems) console.log('  ' + p); process.exit(1); }
console.log('✓ figure-fitted: the fitted body builds sound at every build and weight, follows its table, and leaves the old key alone');
