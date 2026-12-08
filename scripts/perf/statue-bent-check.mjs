// statue-bent-check: does the statue's copper, smoothed once with its build (RENDER_TUNE.statueBent), reach the
// GPU with the normals and metal codes the stream's own smoothing gave it?
//
//   node scripts/perf/statue-bent-check.mjs
//
// Paints views that hold the fisherman statue with statueBent off and on, takes each frame's metal solids, runs
// them through the solids layer's smoothing as uploadSolids does (smoothMetalSet over the frame's metals), and
// compares every metal face's vertex normals and metal code. Exits 1 on a difference over 1e-6.
import { openScene } from './scene.mjs';
import { smoothMetalSet } from '../../client/game/js/panels/gl/solids.js';

const scene = await openScene({ record: false });
const T = scene.ws.RENDER_TUNE;
const VIEWS = [];
for (const [x, y] of [[917, 909], [916, 911], [918, 912]]) for (let h = 0; h < 360; h += 45) VIEWS.push({ at: [x, y], h });
const copper = (bay) => {
  const metals = (bay || []).filter((q) => q && q.m != null && q.n && !q.film && !q.interior);
  for (const q of metals) { delete q.vn; delete q._vnOwn; delete q.m0; }
  smoothMetalSet(metals);
  return metals;   // every metal: a face left out of the map (`alone`) mustn't change a neighbour's normals
};
const side = (v) => {
  const out = [];
  for (const V of VIEWS) {
    const base = scene.view(V.at, 'cab', { hour: 13, heading: V.h });
    let s; for (let i = 0; i < 3; i++) s = scene.paint({ ...base, heading: V.h });
    out.push(copper(s.bay).map((q) => ({ m: q.m, vn: q.vn.map((n) => n.slice()), p: q.p.map((p) => p.slice()) })));
  }
  return out;
};
T.statueBent = 0; const A = side(0);
T.statueBent = 1; const B = side(1);
scene.close();
let faces = 0, bad = 0; const shown = [];
for (let i = 0; i < A.length; i++) {
  if (A[i].length !== B[i].length) { bad++; shown.push(`view ${i}: ${A[i].length} metal faces off, ${B[i].length} on`); continue; }
  for (let k = 0; k < A[i].length; k++) {
    const a = A[i][k], b = B[i][k]; faces++;
    let d = Math.abs(a.m - b.m);
    for (let j = 0; j < a.vn.length; j++) for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(a.vn[j][c] - b.vn[j][c]));
    if (d > 1e-6) { bad++; if (shown.length < 5) shown.push(`view ${i} face ${k}: differs by ${d.toExponential(2)} (m ${a.m} vs ${b.m})`); }
  }
}
for (const s of shown) console.error('  ✗ ' + s);
if (!faces && !bad) { console.error('statue-bent-check: no metal faces in any view'); process.exit(1); }
if (bad) { console.error(`✗ statue-bent-check: ${bad} of ${faces} metal faces differ`); process.exit(1); }
console.log(`✓ statue-bent-check: ${faces} metal faces over ${A.length} views, normals and metal codes identical`);
