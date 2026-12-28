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
//     old tree's faces in as well, or sends no wind;
//   · a tree on grass, in a forest or on open city ground (grownTreesGL) goes back to a flat card near the eye, is drawn
//     both ways at once, stands on the line you walk, or grows past heroTreeFar;
//   · the card it falls back to, or a rock's, a shrub's or a plant's, hangs head down inside the ground, where nobody sees it;
//   · the bark (RENDER_TUNE.treeTex) is cut down one side of a branch, runs across it, is wrung where the branch turns, or
//     doesn't tile; a trunk ends at the ground with a gap under it, or loses its roots or its round outline;
//   · the crown's egg, which says how much crown is between a leaf and the sun, misses the leaves it stands for;
//   · the leaves glow at night, in rain or under cloud, or the switch is lost, on for a phone, or not in the bench list.
//
// Mutations it is checked against:
//   · grow with Math.random                         → the same-tree check fires
//   · set a branch's parent to its own index        → the parents-first check fires
//   · drop the h * h on the trunk's bend             → the foot check fires
//   · change WIND_SWING without the shader           → impossible: it's written in; the twin check reads it
//   · leave the hero path's tree() drawing faces     → the old-tree-faces check fires
//   · grownTreesGL returns false                    → the grass, forest and city-ground checks fire
//   · loneX and loneY return 0                      → the walking-line check fires
//   · leave `up` off the tree cards, or the plants'  → the upright check fires
//   · don't round the bark's repeats (woodTube's `turns`)      → the whole-repeats check fires
//   · make each ring's frame afresh from its direction         → the wrung-bark check fires
//   · start the trunk at z 0, or drop trunkShape               → the sunk-foot and the root checks fire
//   · crownEgg's radius halved                                 → the egg check fires
//   · treeSun without its night, or without its cloud          → the sun checks fire
//   · read the bark with texture() inside its branch           → the derivatives check fires
import { loadWindshield, stubCanvas } from './dom-stub.mjs';
import { readFileSync } from 'node:fs';
import { BARK_OF, TREE_MESHES, TRUNK_SUNK, FIR_VARIANT } from '../../client/game/js/panels/gl/tree-kit.js';
import { BARK_FAMILIES, paintBark } from '../../client/game/js/panels/gl/core/detail/bark-families.js';
import { growTree, bendPoint, TREE_STRIDE, TREE_VARIANTS, CONIFER_VARIANT, WILLOW_VARIANT, TREE_DEPTH, WIND_LEAN, WIND_SWING, WIND_FREQ, WHIP_ROOT, WHIP_LAG, WHIP_GIVE } from '../../client/game/js/panels/gl/tree-kit.js';
import { PARK_TREES_GLSL } from '../../client/game/js/panels/gl/park-trees.js';
import { cardEdges } from '../../client/game/js/panels/gl/billboards.js';
import { TILE_M } from '../../client/shared/world-scale.js';

const DUSK = 0.45;   // the most sun a leaf can have at 17:42 (0.54 by the sun's height alone)
const REPORT = process.argv.includes('--report');
const problems = [];
const report = [];
const BUDGET = [52000, 13000];   // vertices a near and a far tree
const WILLOW_BUDGET = [142000, 26000];   // the willow's: its whips are most of it, and the layer draws at most five near ones

// ── THE TREES THEMSELVES ──────────────────────────────────────────────────────
const hashOf = (a) => { let h = 2166136261; const u = new Uint32Array(a.buffer, a.byteOffset, a.length); for (let i = 0; i < u.length; i++) { h ^= u[i]; h = Math.imul(h, 16777619); } return h >>> 0; };
for (let lod = 0; lod < 2; lod++) for (const v of [...Array(TREE_VARIANTS).keys(), CONIFER_VARIANT, WILLOW_VARIANT]) {
  const wil = v === WILLOW_VARIANT, budget = (wil ? WILLOW_BUDGET : BUDGET)[lod];
  const name = `${lod ? 'far' : 'near'} ${v === CONIFER_VARIANT ? 'conifer' : wil ? 'willow' : v}`;
  const t = growTree(v, lod), again = growTree(v, lod);
  if (hashOf(t.data) !== hashOf(again.data) || hashOf(t.piv) !== hashOf(again.piv)) problems.push(`${name}: the same seed grew a different tree twice`);
  if (t.verts > budget) problems.push(`${name}: ${t.verts} vertices, over its budget of ${budget}`);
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
  // (a willow's branches carry a thin line and its whips the tress's, so only the others' wood is all inked)
  if (!wil && woodInk < wood * 0.99) problems.push(`${name}: ${wood - woodInk} of ${wood} wood vertices carry no ink, so the trunk has no outline`);
  // ── THE BARK ──
  // A tube is written two triangles a side, six corners: near ring k, k+1, far ring k+1, and near k, far k+1, far k. So the
  // bark's corners are read straight off them.
  {
    const at = (i) => { const o = i * TREE_STRIDE; return { p: [D[o], D[o + 1], D[o + 2]], u: D[o + 7], v: D[o + 8], sh: D[o + 9], ax: [D[o + 11], D[o + 12], D[o + 13]], n: [D[o + 15], D[o + 16], D[o + 17]], b: D[o + 14] }; };
    const seen = new Map();
    let shade = 0, axis = 0, cut = 0, wrung = 0, sides = 0, sunk = 9;
    const foot = [], rings = {};
    for (let i = 0; i < t.verts; i++) {
      const o = i * TREE_STRIDE;
      if (D[o + 6] > 0.5 || D[o + 10] >= 0) continue;
      const q = at(i);
      if (!(q.sh > 0.3 && q.sh <= 1.0001)) shade++;
      if (Math.abs(Math.hypot(...q.ax) - 1) > 1e-3) axis++;
      // the same corner written twice, from the panel on each side of it: its bark has to be a whole repeat apart, or none
      // (not a branch's tip, where every side comes to one point and the normal is the branch's own way)
      if (q.n[0] * q.ax[0] + q.n[1] * q.ax[1] + q.n[2] * q.ax[2] > 0.999) continue;
      const key = q.b + '|' + q.p.map((x) => x.toFixed(4)).join() + '|' + q.v.toFixed(3), u0 = seen.get(key);
      if (u0 == null) seen.set(key, q.u); else { const d = Math.abs(q.u - u0); if (Math.abs(d - Math.round(d)) > 2e-3) cut++; }
      if (q.b === 0) {
        sunk = Math.min(sunk, q.p[2]);
        (rings[q.v.toFixed(4)] = rings[q.v.toFixed(4)] || []).push(q);
      }
    }
    // the trunk's second ring is the one at the ground
    for (const q of rings[Object.keys(rings).sort((a, b) => a - b)[1]] || []) foot.push(Math.hypot(q.p[0], q.p[1]));
    // a panel's near corner and the far one straight above it face the same way, once the branch's own turn between them is
    // taken out. In a wrung tube they don't. (They're straight above each other when only the bark's lean parts their u. A tip and an
    // elbow are left out: the normals there lean along the branch.)
    for (let i = 0; i + 5 < t.verts; i += 3) {
      const o = i * TREE_STRIDE;
      if (D[o + 6] > 0.5 || D[o + 10] >= 0) continue;
      const a = at(i), c = at(i + 2);
      const dv = Math.abs(a.v - c.v);
      if (dv < 1e-6 || Math.abs(a.u - c.u) > 0.06 * dv + 1e-4) continue;
      const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
      if (Math.abs(dot(a.n, a.ax)) > 0.35 * Math.hypot(...a.n) || Math.abs(dot(c.n, c.ax)) > 0.35 * Math.hypot(...c.n)) continue;
      const g = dot(a.n, c.ax) / Math.max(1e-3, 1 + dot(a.ax, c.ax)), n = a.n.map((x, k) => x - g * (a.ax[k] + c.ax[k]));
      if (dot(n, c.n) < 0.3 * Math.hypot(...n) * Math.hypot(...c.n)) wrung++;
    }
    sides = new Set(foot.map((r, i) => r.toFixed(5))).size;
    if (shade) problems.push(`${name}: ${shade} wood vertices have a shade outside 0.3 to 1`);
    if (axis) problems.push(`${name}: ${axis} wood vertices don't say which way their branch runs, so the bark can't be lit`);
    if (cut) problems.push(`${name}: the bark is cut at ${cut} corners: a whole number of repeats doesn't go round`);
    if (wrung) problems.push(`${name}: ${wrung} panels of wood are wrung, so the bark twists round the branch there`);
    if (Math.abs(sunk + TRUNK_SUNK) > 1e-6) problems.push(`${name}: the trunk starts at ${sunk.toFixed(2)} m, not ${TRUNK_SUNK} m under the ground`);
    const most = Math.max(...foot), least = Math.min(...foot);
    if (!(most > least * 1.1)) problems.push(`${name}: the foot is round to within ${((most / least - 1) * 100).toFixed(0)}%: it has no roots`);
    if (!lod && sides < 12) problems.push(`${name}: the foot has ${sides} corners, so a near trunk shows its sides`);
    // ── THE CROWN'S EGG ── nearly every leaf is in it, and it isn't much bigger than they are
    const [cz, R, hz, taper] = t.egg;
    let inside = 0, all = 0, reach = 0;
    for (let i = 0; i < t.verts; i += 3) {
      const o = i * TREE_STRIDE;
      if (D[o + 6] < 0.5) continue;
      const up = (D[o + 2] - cz) / hz, r = R * Math.max(0.12, 1 - taper * Math.min(1, Math.max(0, up * 0.5 + 0.5))), e = Math.hypot(Math.hypot(D[o], D[o + 1]) / r, up);
      all++; if (e < 1.3) inside++; if (e > 0.75) reach++;
    }
    if (inside < all * 0.9) problems.push(`${name}: ${all - inside} of ${all} leaves are outside the crown's egg, so they'd be taken as in full sun`);
    if (reach < all * 0.1) problems.push(`${name}: the crown's egg is far bigger than the crown, so no leaf would be in the sun`);
    report.push(`${name}: foot ${least.toFixed(2)} to ${most.toFixed(2)} m, ${sides} corners; egg ${t.egg.map((x) => x.toFixed(2)).join(' ')}, ${(inside / all * 100).toFixed(0)}% of its leaves in it`);
  }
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
  // a willow's whips are metres long and stream; in still air they hang all but still
  const most = wil ? 5.5 : 2.2, still = wil ? 0.25 : 0.05;
  if (!(gale > 0.3 && gale < most)) problems.push(`${name}: a gale moves it at most ${gale.toFixed(2)} m, outside 0.3 to ${most}`);
  if (!(calmWood > 0 && calmWood < still)) problems.push(`${name}: in still air the wood moves ${calmWood.toFixed(3)} m, not a little and not none`);
  if (wil) {
    // WHAT MAKES IT A WILLOW: leaf from the crown's top to about knee height and never in the ground, a crown at least as
    // wide as it's tall, and trunk showing under the curtain.
    let lo = 9, hi = 0, wide = 0, low = 0;
    for (let i = 0; i < t.verts; i++) { const o = i * TREE_STRIDE; if (D[o + 6] < 0.5) continue; const z = D[o + 2]; lo = Math.min(lo, z); hi = Math.max(hi, z); wide = Math.max(wide, Math.hypot(D[o], D[o + 1])); if (z < 1.6) low++; }
    if (!(lo > 0 && lo < 1)) problems.push(`${name}: its lowest leaf is ${lo.toFixed(2)} m up, not within a metre of the ground`);
    if (!(low > t.verts * 0.02)) problems.push(`${name}: only ${low} leaf vertices hang below 1.6 m, so the curtain stops short`);
    if (wide * 2 < hi) problems.push(`${name}: ${(wide * 2).toFixed(1)} m across and ${hi.toFixed(1)} m tall, taller than it's wide`);
  }
  report.push(`${name}: ${t.verts} verts, ${t.leaves} leaves, ${W} branches, ${t.bunches} bunches, gale ${gale.toFixed(2)} m`);
}

// ── THE SHADER'S TWIN ─────────────────────────────────────────────────────────
const V = PARK_TREES_GLSL.VERT;
const lit = (a) => a.map((x) => (Number.isInteger(x) ? x.toFixed(1) : String(x))).join(', ');
for (const [n, a] of [['LEAN', WIND_LEAN], ['SWING', WIND_SWING], ['FREQ', WIND_FREQ]]) {
  if (!V.includes(`const float ${n}[4] = float[4](${lit(a)});`)) problems.push(`the shader's ${n} isn't the kit's`);
}
if (!V.includes('0.32 * sin(uWind.w * 0.71 - along * 1.9) + 0.16 * sin(uWind.w * 1.93 - along * 4.3 + 1.7)')) problems.push(`the shader's gust isn't treeGust's`);
if (!V.includes(`- ${lit([WHIP_LAG])} * u)`) || !V.includes(`${lit([WHIP_GIVE])} * mix(${lit([WHIP_ROOT])}, 1.0, u)`)) problems.push(`the shader's whip isn't the kit's (WHIP_ROOT, WHIP_LAG, WHIP_GIVE)`);
if (!V.includes(`i < ${TREE_DEPTH}`)) problems.push(`the shader's branch loop isn't ${TREE_DEPTH} deep`);

// ── THE BARK'S LAYERS AND THE SHADER THAT READS THEM ─────────────────────────
if (BARK_OF.length !== TREE_MESHES) problems.push(`${BARK_OF.length} barks for ${TREE_MESHES} kinds of tree`);
if (BARK_OF.some((b) => !(b.layer >= 0 && b.layer < BARK_FAMILIES.length))) problems.push('a tree names a bark that isn\'t painted');
if (new Set([0, 3, FIR_VARIANT, WILLOW_VARIANT].map((v) => BARK_OF[v].layer)).size !== 4) problems.push('the broadleaf, the poplar, the fir and the willow don\'t each have a bark of their own');
for (const f of BARK_FAMILIES) {
  const n = 128, { a } = paintBark(f, n), h = (x, y) => a[((y % n) * n + (x % n)) * 4 + 3];
  let seam = 0, inner = 0, mean = 0, lo = 255, hi = 0, lean = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.abs(h(x + 1, y) - h(x, y)) + Math.abs(h(y, x + 1) - h(y, x)), o = (y * n + x) * 4;
    if (x === n - 1) seam += d; else inner += d;
    mean += a[o]; lo = Math.min(lo, a[o + 3]); hi = Math.max(hi, a[o + 3]); lean += Math.hypot(a[o + 1] - 128, a[o + 2] - 128) / 127;
  }
  seam /= n; inner /= n * (n - 1); mean /= n * n * 128; lean /= n * n;
  if (seam > inner * 2.5 + 4) problems.push(`the ${f} bark doesn't tile: ${seam.toFixed(1)} across its edge, ${inner.toFixed(1)} within it`);
  if (Math.abs(mean - 1) > 0.03) problems.push(`the ${f} bark's mean is ${mean.toFixed(2)}, not 1, so it tints the wood`);
  if (hi - lo < 90 || lean < (f === 'smooth' ? 0.02 : 0.08)) problems.push(`the ${f} bark is flat: heights ${lo} to ${hi}, leaning ${lean.toFixed(3)}`);
  report.push(`${f} bark: edge ${seam.toFixed(1)}, within ${inner.toFixed(1)}, heights ${lo} to ${hi}, leaning ${lean.toFixed(2)}`);
}
const F = PARK_TREES_GLSL.FRAG, main = F.slice(F.indexOf('void glassMain()'));   // (compose.js names it so)
const once = (s, w) => F.split(s).length - 1 === w;
if (!(main.indexOf('dFdx(vBk.xy)') > 0 && main.indexOf('dFdx(vBk.xy)') < main.indexOf('if (uTreeF.x') && once('textureGrad(uBark', 1) && !F.includes('texture(uBark'))) problems.push('the bark isn\'t read with derivatives taken before its branch, so it shimmers along every trunk\'s edge');
if (!once('propShadow(vW', 1)) problems.push('the shadow map is read in more than one place, and each copy is compiled in full (gl:shader-inline)');
if (!V.includes('if (uTree > 0.0)') || !main.includes('if (uTreeF.x > 0.0)')) problems.push('with treeTex 0 the shader still does the bark\'s work');

// ── THE RECORDS: parkSolidsGL ─────────────────────────────────────────────────
const ws = await loadWindshield();
stubCanvas('__ptrees', 640, 480);
const N = 25, C = 12;
// one tile of `cell` on tarmac, which grows nothing of its own
const scene = (sx, sy, cell) => Array.from({ length: N }, (_, y) => Array.from({ length: N }, (_, x) => (
  x === sx && y === sy ? { kind: 'land', flr: 0, ...cell } : { kind: 'land', biome: 'asphalt', flr: 0 })));
const BASE = {
  cls: 'truck', variant: 'hauler', phase: 'ground', worldBlend: 1, height: 0, eyeH: 0.12, fovMul: 1.22,
  hour: 13, weather: 'clear', speed: 0, heading: 0, mapCenter: { x: 100, y: 100 }, mapOffset: { x: 0, y: 0 },
  wxField: { wind: { kph: 30, dir: 250 } },
};
const clock = globalThis.performance;
globalThis.performance = { ...clock, now: () => 1e6 };
const was = { gl: ws.RENDER_TUNE.gl, floor: ws.RENDER_TUNE.glFloor, bay: ws.RENDER_TUNE.glBay, hero: ws.RENDER_TUNE.heroTrees };
const GROVE = { biome: 'park', pf: 'grove' };
function collect(ahead, hero = 1, cell = GROVE, map = scene(C, C - ahead, cell), at = BASE.mapCenter) {
  let seen = null;
  ws.RENDER_TUNE.gl = 1; ws.RENDER_TUNE.glFloor = 1; ws.RENDER_TUNE.glBay = 1; ws.RENDER_TUNE.heroTrees = hero;
  ws.installGLParkTrees(true);
  ws.installGLWorld((_c, _cam, o) => {
    const bay = o.bay || [];
    seen = { trees: bay.filter((q) => q.tree).map((q) => ({ ...q })), faces: bay.filter((q) => !q.tree).map((q) => ({ p: q.p.map((v) => v.slice()) })), wind: bay.treeWind || null,
      willowCards: (o.scatter || []).filter((q) => q.key.startsWith('fl|willow|')).map((q) => ({ x: q.x, y: q.y })),
      cards: (o.scatter || []).filter((q) => /^(tree|conif)\|/.test(q.key)).map((q) => ({ x: q.x, y: q.y, key: q.key, top: cardEdges(q)[2], bottom: cardEdges(q)[3] })),
      loose: (o.scatter || []).filter((q) => !q.flipY && !/^(tree|conif|actor|mq)\|/.test(q.key)).map((q) => ({ key: q.key, top: cardEdges(q)[2], bottom: cardEdges(q)[3] })) };
    return null;
  });
  try { ws.paintWindshield('__ptrees', { ...BASE, map, mapCenter: at }); }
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
// ── THE SUN ON THEM: a direction and how much of it there is, none at night, in rain or under cloud ──
{
  const sunAt = (o) => { const w0 = { ...BASE }; Object.assign(BASE, o); try { return collect(2)?.wind; } finally { Object.assign(BASE, w0); } };
  const day = sunAt({ hour: 10 });
  if (!day || !(day.tex > 0) || !day.sun || !(day.sun[3] > 0.95)) problems.push(`at ten on a clear day the trees have ${day?.sun ? day.sun[3].toFixed(2) : 'no'} sun`);
  else if (Math.abs(Math.hypot(day.sun[0], day.sun[1], day.sun[2]) - 1) > 1e-6 || !(day.sun[2] > 0.5)) problems.push(`at ten the sun is at (${day.sun.slice(0, 3).map((x) => x.toFixed(2))}), not a unit up in the sky`);
  for (const [what, o] of [['at midnight', { hour: 0 }], ['in rain', { hour: 12, weather: 'rain' }], ['under cloud', { hour: 12, weather: 'overcast' }]]) {
    const w = sunAt(o);
    if (!w?.sun || w.sun[3] > 0.02) problems.push(`${what} the leaves have ${w?.sun ? w.sun[3].toFixed(2) : 'no'} sun, so they${w?.sun ? '\'d glow' : ' weren\'t told'}`);
  }
  // and it goes as the sky does: at 17:42 the sun is still up, and the night has begun
  const low = sunAt({ hour: 17.7 })?.sun;
  report.push(`the sun on the leaves at 17:42: ${low ? low[3].toFixed(3) + ' at a height of ' + low[2].toFixed(3) : 'none'}`);
  if (!low || !(low[2] > 0) || low[3] > DUSK) problems.push(`at 17:42 the leaves still have ${low ? low[3].toFixed(2) : 'no'} sun, over ${DUSK}`);
  const tw = ws.RENDER_TUNE.treeTex; ws.RENDER_TUNE.treeTex = 0;
  const offW = collect(2)?.wind; ws.RENDER_TUNE.treeTex = tw;
  if (offW?.tex || offW?.sun) problems.push('treeTex 0 still sends the bark and the sun');
  if (!(tw > 0) || ws.PHONE_TIER.treeTex !== 0) problems.push('treeTex isn\'t on by default and 0 on a phone');
  if (!/\['treeTex', '[^']+', ONOFF\]/.test(readFileSync(new URL('../../client/game/js/panels/tablet-os.js', import.meta.url), 'utf8'))) problems.push('treeTex has no line in the bench list (tablet-os.js)');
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

// ── THE RECORDS: grownTreesGL, on grass, in a forest and on open city ground ──
const grass = collect(2, 1, { biome: 'parkland' });
if (grass) {
  if (grass.trees.length !== 1) problems.push(`a grass tile two tiles ahead sent ${grass.trees.length} tree records, not its 1`);
  if (grass.cards.length) problems.push(`a grass tile near the eye still sends ${grass.cards.length} flat tree cards`);
  for (const r of grass.trees) {
    const ox = Math.abs(r.x), oy = Math.abs(r.y + 2);
    if (!(ox > 0.15 && oy > 0.15 && ox < 0.32 && oy < 0.32)) problems.push(`the grass tile's tree stands ${ox.toFixed(2)}, ${oy.toFixed(2)} of a tile off its centre: on a line you walk, or over the edge`);
  }
}
const wood = collect(2, 1, { biome: 'forest' });
if (wood) {
  if (!(wood.trees.length >= 4 && wood.trees.length <= 6)) problems.push(`a forest tile two tiles ahead sent ${wood.trees.length} tree records, not 4 to 6`);
  if (!wood.trees.some((r) => r.con) || !wood.trees.some((r) => !r.con)) problems.push('a forest tile isn\'t a mix of conifers and broadleaves');
  if (wood.cards.length) problems.push(`a forest tile near the eye still sends ${wood.cards.length} flat tree cards`);
  for (const r of wood.trees) if (Math.hypot(r.x, r.y + 2) < 0.12) { problems.push('a forest tree stands on the middle of its tile, where a walker arrives'); break; }
}
for (const r of [...(grass?.trees || []), ...(wood?.trees || [])]) {
  if (![r.x, r.y, r.s, r.h, r.ph, r.dim, r.a, r.d, r.v].every(Number.isFinite)) { problems.push('a wood\'s tree record carries a non-finite number'); break; }
  if (!(r.s > 0.8 / TILE_M && r.s < 1.4 / TILE_M)) { problems.push(`a wood's tree is ${(r.s * TILE_M).toFixed(2)} of its grown size, outside 0.8 to 1.4`); break; }
}
const city = collect(0, 1, null, Array.from({ length: N }, () => Array.from({ length: N }, () => ({ kind: 'land', biome: 'citycore', flr: 0 }))));
if (city && !city.trees.length) problems.push('open city ground near the eye grew no trees at all');
if (city) { const by = city.cards.filter((q) => Math.hypot(q.x, q.y) < 6); if (by.length) problems.push(`open city ground still sends ${by.length} flat tree cards within six tiles`); }
ws.RENDER_TUNE.heroTreeFar = 6;
for (const biome of ['parkland', 'forest']) {
  const q = collect(9, 1, { biome });
  if (q && (q.trees.length || !q.cards.length)) problems.push(`a ${biome} tile past heroTreeFar sent ${q.trees.length} grown trees and ${q.cards.length} cards, not cards alone`);
}
ws.RENDER_TUNE.heroTreeFar = farWas;
for (const biome of ['parkland', 'forest']) {
  const q = collect(2, 0, { biome });
  if (q && (q.trees.length || !q.cards.length)) problems.push(`with heroTrees 0 a ${biome} tile sent ${q.trees.length} grown trees and ${q.cards.length} cards, not cards alone`);
}

// ── THE WILD WILLOWS: a marsh's, grown near the eye on the spot and at the size of the card they hand over to ──
// Stood in the willows at 906,936 (content/map/flora.json, weeping).
const marsh = Array.from({ length: N }, () => Array.from({ length: N }, () => ({ kind: 'land', biome: 'marsh', flr: 0 })));
const wet = collect(0, 1, null, marsh, { x: 906, y: 936 }), wetOff = collect(0, 0, null, marsh, { x: 906, y: 936 });
if (wet && wetOff) {
  const wil = wet.trees.filter((r) => r.wil);
  if (!wil.length) problems.push('a marsh of willows near the eye grew none');
  if (wet.willowCards.some((q) => Math.hypot(q.x, q.y) < 12)) problems.push('a marsh still sends flat willow cards near the eye');
  if (wetOff.trees.length || !wetOff.willowCards.length) problems.push('with heroTrees 0 a marsh doesn\'t send its willows as cards');
  if (wil.some((r) => r.y < -1 && !wetOff.willowCards.some((q) => Math.hypot(q.x - r.x, q.y - r.y) < 1e-3))) problems.push('a grown willow stands on a different spot from its card');   // (ahead of the eye: a card behind it isn't sent)
  for (const r of wil) if (!(r.s * TILE_M * 8.1 > 10 && r.s * TILE_M * 8.1 < 20)) { problems.push(`a wild willow is ${(r.s * TILE_M * 8.1).toFixed(1)} m tall, not 10 to 20`); break; }
}

// The card's top has to be above its anchor in clip space, where y goes up, and only its shadow below it.
const upright = (what, seen) => { for (const q of seen?.cards || []) if (!(q.top > 0 && q.top > 3 * Math.abs(q.bottom))) { problems.push(`${what}: the ${q.key} card reaches ${q.top.toFixed(0)} px up from its anchor and ${(-q.bottom).toFixed(0)} down, so it's buried`); break; } };
upright('a grass tile with heroTrees 0', collect(2, 0, { biome: 'parkland' }));
upright('a forest tile with heroTrees 0', collect(2, 0, { biome: 'forest' }));
// The same for the rocks, scrub and plants, on every ground that scatters them. A card sent flipped (markBillboard) is
// the right way up already; the street people's card and the marquee's neon are known to be buried and are left out.
// Stood out in the scrub at 1068,978: BASE's 100,100 is off the map, where the ecology grows nothing.
let loose = 0, plants = 0;
for (const biome of ['redrock', 'scrub', 'cliff', 'hardpan', 'alkali', 'ash', 'badlands', 'wasteland']) for (const flora of [0, 1]) {
  const f0 = ws.RENDER_TUNE.flora; ws.RENDER_TUNE.flora = flora;
  const seen = collect(0, 1, null, Array.from({ length: N }, () => Array.from({ length: N }, () => ({ kind: 'land', biome, flr: 0 }))), { x: 1068, y: 978 });
  ws.RENDER_TUNE.flora = f0;
  for (const q of seen?.loose || []) if (q.key.startsWith('fl|')) plants++; else loose++;
  upright(`${biome} ground, flora ${flora}`, { cards: seen?.loose });
}
if (!loose || !plants) problems.push(`${loose} rock and scrub cards and ${plants} plant cards were sent on the wasteland grounds, so one kind wasn't checked`);
if (REPORT) report.push(`${loose} rock and scrub cards and ${plants} plants checked upright`);

ws.RENDER_TUNE.gl = was.gl; ws.RENDER_TUNE.glFloor = was.floor; ws.RENDER_TUNE.glBay = was.bay; ws.RENDER_TUNE.heroTrees = was.hero;
globalThis.performance = clock;

if (REPORT) for (const r of report) console.log('  ' + r);
if (problems.length) {
  console.error('✗ park-trees');
  for (const p of problems) console.error('  · ' + p);
  process.exit(1);
}
console.log(`  ✓ park-trees: ${TREE_VARIANTS * 2 + 4} trees grown alike, bent from their pivots, and swapped in near the eye in parks, on grass, in forest, in a marsh and on city ground`);
