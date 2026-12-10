// park-trees: the park trees grown leaf by leaf (gl/tree-kit.js) and drawn in the wind (gl/park-trees.js).
//
//   node scripts/shapes/park-trees.mjs
//   node scripts/shapes/park-trees.mjs --report
//
// docs/proposals/park-trees.md is the plan. What can go wrong without a picture saying so:
//
//   · a tree grows differently on another machine (the die isn't the seed's), or past its vertex budget;
//   · a vertex names a branch that isn't there, or a branch's parent comes after it, or the chain is
//     deeper than the shader's loop, so the bend reads garbage or stops short;
//   · the bend moves the foot of the trunk, or flings the crown in a gale, or a still day freezes it;
//   · the shader and bendPoint drift apart (the wind's numbers are written into the GLSL from the kit);
//   · the ink vectors (the comic outline) are longer than a unit or missing from the wood;
//   · parkSolidsGL stops swapping the old tree for a record near the eye, swaps it far off, leaves the
//     old tree's faces in as well, or sends no wind.
//
// Mutations it is checked against:
//   · grow with Math.random                         → the same-tree check fires
//   · set a branch's parent to its own index        → the parents-first check fires
//   · drop the h * h on the trunk's bend             → the foot check fires
//   · change WIND_SWING without the shader           → impossible: it's written in; the twin check reads it
//   · leave the hero path's tree() drawing faces     → the old-tree-faces check fires
import { loadWindshield, stubCanvas } from './dom-stub.mjs';
import { growTree, bendPoint, TREE_STRIDE, TREE_VARIANTS, TREE_DEPTH, WIND_LEAN, WIND_SWING, WIND_FREQ } from '../../client/game/js/panels/gl/tree-kit.js';
import { PARK_TREES_GLSL } from '../../client/game/js/panels/gl/park-trees.js';
import { TILE_M } from '../../client/shared/world-scale.js';

const REPORT = process.argv.includes('--report');
const problems = [];
const report = [];
const BUDGET = [52000, 13000];   // vertices a near and a far tree

// ── THE TREES THEMSELVES ──────────────────────────────────────────────────────
const hashOf = (a) => { let h = 2166136261; const u = new Uint32Array(a.buffer, a.byteOffset, a.length); for (let i = 0; i < u.length; i++) { h ^= u[i]; h = Math.imul(h, 16777619); } return h >>> 0; };
for (let lod = 0; lod < 2; lod++) for (let v = 0; v < TREE_VARIANTS; v++) {
  const name = `${lod ? 'far' : 'near'} ${v}`;
  const t = growTree(v, lod), again = growTree(v, lod);
  if (hashOf(t.data) !== hashOf(again.data) || hashOf(t.piv) !== hashOf(again.piv)) problems.push(`${name}: the same seed grew a different tree twice`);
  if (t.verts > BUDGET[lod]) problems.push(`${name}: ${t.verts} vertices, over its budget of ${BUDGET[lod]}`);
  if (t.verts % 3) problems.push(`${name}: ${t.verts} vertices isn't whole triangles, and the shader takes a corner from gl_VertexID % 3`);
  if (!(t.height > 4.5 && t.height < 8.5)) problems.push(`${name}: ${t.height.toFixed(2)} m tall, not a park tree of 4.5 to 8.5 m`);
  if (t.leaves < (lod ? 800 : 4000)) problems.push(`${name}: only ${t.leaves} leaves`);
  const W = t.branches, P = t.piv, D = t.data;
  // parents first, and no chain deeper than the shader walks
  for (let b = 0; b < W; b++) {
    const parent = P[b * 4 + 3];
    if (b === 0 ? parent !== -1 : !(parent >= 0 && parent < b)) { problems.push(`${name}: branch ${b}'s parent is ${parent}, not one grown before it`); break; }
    let depth = 0;
    for (let k = b; k >= 0; k = P[k * 4 + 3]) depth++;
    if (depth > TREE_DEPTH) { problems.push(`${name}: branch ${b} is ${depth} deep, past the shader's ${TREE_DEPTH}`); break; }
    const lv = P[(2 * W + b) * 4];
    if (lv !== depth - 1) { problems.push(`${name}: branch ${b} says it is level ${lv} at depth ${depth}`); break; }
  }
  let bad = 0, woodInk = 0, wood = 0, longInk = 0;
  for (let i = 0; i < t.verts; i++) {
    const o = i * TREE_STRIDE;
    for (let k = 0; k < TREE_STRIDE; k++) if (!Number.isFinite(D[o + k])) bad++;
    const b = D[o + 14];
    if (!(b >= 0 && b < W && b === Math.round(b))) bad++;
    const ink = Math.hypot(D[o + 15], D[o + 16], D[o + 17]);
    if (ink > 1.0001) longInk++;
    if (D[o + 10] < 0) { wood++; if (ink > 0.99) woodInk++; }
  }
  if (bad) problems.push(`${name}: ${bad} non-finite values or branch indices out of range`);
  if (longInk) problems.push(`${name}: ${longInk} ink vectors longer than a unit, which would widen the line past its most px`);
  if (woodInk < wood * 0.99) problems.push(`${name}: ${wood - woodInk} of ${wood} wood vertices carry no ink, so the trunk has no outline`);
  // ── THE BEND ──
  let foot = 0, gale = 0, calmWood = 0;
  const step = lod ? 3 : 7;
  for (let i = 0; i < t.verts; i += step) {
    const o = i * TREE_STRIDE, r = [D[o], D[o + 1], D[o + 2]];
    for (const tt of [0.5, 7.3, 41]) {
      const g = bendPoint(t, i, { dx: 0.6, dy: 0.8, s: 1, t: tt }, 1.1, 0.3, 5);
      const d = Math.hypot(g[0] - r[0], g[1] - r[1], g[2] - r[2]);
      if (r[2] < 0.01) foot = Math.max(foot, d);
      gale = Math.max(gale, d);
      if (D[o + 10] < 0) calmWood = Math.max(calmWood, (() => { const c = bendPoint(t, i, { dx: 0.6, dy: 0.8, s: 0, t: tt }); return Math.hypot(c[0] - r[0], c[1] - r[1], c[2] - r[2]); })());
    }
  }
  if (foot > 1e-6) problems.push(`${name}: the foot of the trunk moves ${foot.toFixed(4)} m in the wind`);
  if (!(gale > 0.3 && gale < 2.2)) problems.push(`${name}: a gale moves it at most ${gale.toFixed(2)} m, outside 0.3 to 2.2`);
  if (!(calmWood > 0 && calmWood < 0.05)) problems.push(`${name}: in still air the wood moves ${calmWood.toFixed(3)} m, not a little and not none`);
  report.push(`${name}: ${t.verts} verts, ${t.leaves} leaves, ${W} branches, ${t.bunches} bunches, gale ${gale.toFixed(2)} m`);
}

// ── THE SHADER'S TWIN ─────────────────────────────────────────────────────────
const V = PARK_TREES_GLSL.VERT;
const lit = (a) => a.map((x) => (Number.isInteger(x) ? x.toFixed(1) : String(x))).join(', ');
for (const [n, a] of [['LEAN', WIND_LEAN], ['SWING', WIND_SWING], ['FREQ', WIND_FREQ]]) {
  if (!V.includes(`const float ${n}[4] = float[4](${lit(a)});`)) problems.push(`the shader's ${n} isn't the kit's`);
}
if (!V.includes('0.32 * sin(uWind.w * 0.71 - along * 1.9) + 0.16 * sin(uWind.w * 1.93 - along * 4.3 + 1.7)')) problems.push(`the shader's gust isn't treeGust's`);
if (!V.includes(`i < ${TREE_DEPTH}`)) problems.push(`the shader's branch loop isn't ${TREE_DEPTH} deep`);

// ── THE RECORDS: parkSolidsGL ─────────────────────────────────────────────────
const ws = await loadWindshield();
stubCanvas('__ptrees', 640, 480);
const N = 25, C = 12;
const scene = (sx, sy) => Array.from({ length: N }, (_, y) => Array.from({ length: N }, (_, x) => (
  x === sx && y === sy ? { kind: 'land', biome: 'park', flr: 0, pf: 'grove' } : { kind: 'land', biome: 'citycore', flr: 0 })));
const BASE = {
  cls: 'truck', variant: 'hauler', phase: 'ground', worldBlend: 1, height: 0, eyeH: 0.12, fovMul: 1.22,
  hour: 13, weather: 'clear', speed: 0, heading: 0, mapCenter: { x: 100, y: 100 }, mapOffset: { x: 0, y: 0 },
  wxField: { wind: { kph: 30, dir: 250 } },
};
const clock = globalThis.performance;
globalThis.performance = { ...clock, now: () => 1e6 };
const was = { gl: ws.RENDER_TUNE.gl, floor: ws.RENDER_TUNE.glFloor, bay: ws.RENDER_TUNE.glBay, hero: ws.RENDER_TUNE.heroTrees };
function collect(ahead, hero = 1) {
  let seen = null;
  ws.RENDER_TUNE.gl = 1; ws.RENDER_TUNE.glFloor = 1; ws.RENDER_TUNE.glBay = 1; ws.RENDER_TUNE.heroTrees = hero;
  ws.installGLParkTrees(true);
  ws.installGLWorld((_c, _cam, o) => {
    const bay = o.bay || [];
    seen = { trees: bay.filter((q) => q.tree).map((q) => ({ ...q })), faces: bay.filter((q) => !q.tree).map((q) => ({ p: q.p.map((v) => v.slice()) })), wind: bay.treeWind || null };
    return null;
  });
  try { ws.paintWindshield('__ptrees', { ...BASE, map: scene(C, C - ahead) }); }
  finally { ws.installGLWorld(null); ws.installGLParkTrees(false); }
  return seen;
}
const maxZ = (faces) => faces.reduce((m, q) => Math.max(m, ...q.p.map((v) => v[2])), 0);
const near = collect(2);
if (!near) problems.push('the GL frame never reached the hook');
else {
  if (near.trees.length !== 4) problems.push(`a grove two tiles ahead sent ${near.trees.length} tree records, not its 4`);
  for (const r of near.trees) {
    if (![r.x, r.y, r.s, r.h, r.ph, r.dim, r.a, r.d].every(Number.isFinite)) { problems.push('a tree record carries a non-finite number'); break; }
    if (!(r.s > 0.8 / TILE_M && r.s < 1.4 / TILE_M)) { problems.push(`a tree's size is ${(r.s * TILE_M).toFixed(2)} of the park's, not about 1`); break; }
    if (!(r.v >= 0 && r.v < TREE_VARIANTS)) { problems.push(`a tree names variant ${r.v}`); break; }
    if (!r.leaf || !r.leaf.every((c) => c >= 0 && c <= 1)) { problems.push('a tree\'s leaf colour isn\'t 0..1'); break; }
    if (!r.p || r.p.length < 3) { problems.push('a tree has no crown disc for the shadow map'); break; }
  }
  const xs = near.trees.map((r) => r.x), ys = near.trees.map((r) => r.y);
  if (near.trees.length && (Math.max(...xs) - Math.min(...xs) > 1 || Math.max(...ys) - Math.min(...ys) > 1)) problems.push('the grove\'s trees aren\'t on one tile');
  const z = maxZ(near.faces);
  if (z > 0.08) problems.push(`the grove near the eye still sends faces up to z ${z.toFixed(3)}: the old trees are drawn as well as the new`);
  const w = near.wind;
  if (!w || ![w.dx, w.dy, w.s, w.t, w.ox, w.oy].every(Number.isFinite)) problems.push('the bay list carries no usable treeWind');
  else if (Math.abs(Math.hypot(w.dx, w.dy) - 1) > 1e-6 || !(w.s > 0 && w.s <= 1)) problems.push(`the tree wind is (${w.dx}, ${w.dy}) at ${w.s}, not a unit direction and a strength`);
}
// the hand-over to the old tree, probed with the reach pinned short (the game's reaches past the park draw range)
const farWas = ws.RENDER_TUNE.heroTreeFar; ws.RENDER_TUNE.heroTreeFar = 6;
const far = collect(9);
ws.RENDER_TUNE.heroTreeFar = farWas;
if (far && far.trees.length) problems.push(`a grove nine tiles ahead sent ${far.trees.length} tree records, past heroTreeFar`);
if (far && maxZ(far.faces) < 0.2) problems.push('a grove nine tiles ahead has no tree faces: past heroTreeFar the old tree must stand');
const off = collect(2, 0);
if (off && off.trees.length) problems.push('heroTrees 0 still sent tree records');
if (off && maxZ(off.faces) < 0.2) problems.push('with heroTrees 0 the grove has no trees at all');

ws.RENDER_TUNE.gl = was.gl; ws.RENDER_TUNE.glFloor = was.floor; ws.RENDER_TUNE.glBay = was.bay; ws.RENDER_TUNE.heroTrees = was.hero;
globalThis.performance = clock;

if (REPORT) for (const r of report) console.log('  ' + r);
if (problems.length) {
  console.error('✗ park-trees');
  for (const p of problems) console.error('  · ' + p);
  process.exit(1);
}
console.log(`  ✓ park-trees: ${TREE_VARIANTS * 2} trees grown alike, bent from their pivots, and swapped in near the eye`);
