// desert-plants: the cacti and desert plants grown spine by spine (gl/cactus-kit.js), and what grows round the Reach.
//
//   node scripts/shapes/desert-plants.mjs
//   node scripts/shapes/desert-plants.mjs --report
//
// docs/proposals/desert-plants.md is the plan. What can go wrong without a picture saying so:
//
//   · a plant grows differently on another machine, or past its vertex budget (a stand of them is most of a frame's vertices);
//   · a vertex names a branch that isn't there, or a plant floats over the ground or stands well under it;
//   · its near, far and card levels are different sizes, so it jumps as you walk up to it, or it isn't the height its form's
//     card is (FLORA_FORM_H);
//   · a form in the ecology has no plant, or its far card paints nothing;
//   · a plant with no flower colour is drawn in flower;
//   · the country round the Reach goes back to a handful of species, or its own species turn up somewhere else;
//   · the low growth (flora.js floraUnder) stands on top of a placed plant, isn't sent near the eye, is sent behind it or from
//     the air, or comes in all at once at the edge of its reach.
//
// Mutations it is checked against:
//   · grow with Math.random                           → the same-plant check fires
//   · drop done()'s scaling to the form's height      → the height check fires
//   · take the halo off a species                     → the only-round-the-Reach check fires
//   · understoryGL returns at once, or loses its fade → the low growth checks fire
import { loadWindshield, stubCanvas } from './dom-stub.mjs';
import { TREE_STRIDE, TREE_DEPTH } from '../../client/game/js/panels/gl/tree-kit.js';
import { MAT, DESERT_BASE, DESERT_KINDS, DESERT_FORMS, desertKind, desertShade, growDesert, paintDesert } from '../../client/game/js/panels/gl/cactus-kit.js';
import { FLORA_FORM_H } from '../../client/game/js/panels/glass/flora-draw.js';
import { FLORA_FORMS, floraPlaced, floraAt, floraUnder, floraSpecies } from '../../client/shared/flora.js';

const problems = [], report = [];
const REPORT = process.argv.includes('--report');
const BUDGET = [60000, 11500, 2700];   // vertices a near, a far and a card-and-shadow plant

// ── THE PLANTS ────────────────────────────────────────────────────────────────
const hashOf = (a) => { let h = 2166136261; const u = new Uint32Array(a.buffer, a.byteOffset, a.length); for (let i = 0; i < u.length; i++) { h ^= u[i]; h = Math.imul(h, 16777619); } return h >>> 0; };
const mats = new Set(Object.values(MAT)), tallest = {};
DESERT_KINDS.forEach((k, i) => {
  const v = DESERT_BASE + i, size = [];
  for (let lod = 0; lod < (k.soft ? 2 : 3); lod++) {
    const name = `${['near', 'far', 'card'][lod]} ${k.id}`, t = growDesert(v, lod), D = t.data, W = t.branches, P = t.piv;
    if (lod === 1 && hashOf(D) !== hashOf(growDesert(v, lod).data)) problems.push(`${name}: the same seed grew a different plant twice`);
    if (t.verts > BUDGET[lod]) problems.push(`${name}: ${t.verts} vertices, over its budget of ${BUDGET[lod]}`);
    if (!t.verts || t.verts % 3) problems.push(`${name}: ${t.verts} vertices isn't whole triangles`);
    for (let b = 0; b < W; b++) {
      let depth = 0;
      for (let q = b; q >= 0 && depth <= TREE_DEPTH; q = P[q * 4 + 3]) depth++;
      if ((b && !(P[b * 4 + 3] < b)) || depth > TREE_DEPTH) { problems.push(`${name}: branch ${b}'s parents don't lead back to its foot in ${TREE_DEPTH}`); break; }
    }
    let bad = 0, lo = 9, hi = 0, r = 0;
    for (let q = 0; q < t.verts; q++) {
      const o = q * TREE_STRIDE, b = D[o + 14];
      for (let j = 0; j < TREE_STRIDE; j++) if (!Number.isFinite(D[o + j])) bad++;
      if (!(b >= 0 && b < W && b === Math.round(b)) || !mats.has(D[o + 6])) bad++;
      lo = Math.min(lo, D[o + 2]); hi = Math.max(hi, D[o + 2]);
      if (D[o + 2] > 0.15) r = Math.max(r, Math.hypot(D[o], D[o + 1]));   // (not a cholla's dropped joints, which only the near ones have)
    }
    if (bad) problems.push(`${name}: ${bad} values that aren't numbers, or name a branch or a material there isn't`);
    if (lo > 0.02 || lo < -0.6) problems.push(`${name}: its foot is at ${lo.toFixed(2)} m, not in the ground`);
    size.push([hi, r]);
    if (k.id !== 'agave_bloom') tallest[k.form] = Math.max(tallest[k.form] || 0, hi);   // (its stalk stands over the card's height on purpose, and its card draws it too)
    if (REPORT) report.push(`${name}: ${t.verts} vertices, ${hi.toFixed(2)} m tall, ${r.toFixed(2)} m out`);
  }
  for (const [n, s] of size.entries()) if (Math.abs(s[0] / size[0][0] - 1) > 0.1 || Math.abs(s[1] / size[0][1] - 1) > 0.15) problems.push(`${k.id}: level ${n} is ${s.map((x) => x.toFixed(2)).join(' by ')} m and the near one ${size[0].map((x) => x.toFixed(2)).join(' by ')}, so it jumps where one takes over`);
  const S = desertShade(v);
  if (!S.length || S.length % 9 || !S.every(Number.isFinite)) problems.push(`${k.id}: its shadow isn't whole triangles`);
  if (!FLORA_FORMS.includes(k.form)) problems.push(`${k.id}: ${k.form} isn't a form the ecology knows`);
});
for (const f in tallest) if (!(Math.abs(tallest[f] / FLORA_FORM_H[f] - 1) < 0.15)) problems.push(`the tallest ${f} is ${tallest[f].toFixed(2)} m and its card ${FLORA_FORM_H[f]} m (FLORA_FORM_H), so it changes size where one takes over`);

// ── THE CARDS ─────────────────────────────────────────────────────────────────
for (const form of DESERT_FORMS) for (let v = 0; v < 3; v++) {
  const id = DESERT_KINDS[desertKind(form, v)].id, painted = [0, 0];
  for (const two of [0, 1]) {
    let faces = 0, off = 0;
    const g = { fillStyle: '', beginPath() {}, moveTo(x, y) { if (!Number.isFinite(x + y)) off++; }, lineTo(x, y) { if (!Number.isFinite(x + y)) off++; }, closePath() {}, fill() { faces++; } };
    paintDesert(g, 50, 100, 20, { form, v, seed: 7, scale: 1, rgb: [90, 120, 80], accent: two ? [250, 200, 60] : null }, (c) => `rgb(${c.map(Math.round)})`);
    if (off) problems.push(`${id}'s card has ${off} points that aren't numbers`);
    painted[two] = faces;
  }
  if (painted[0] < 40) problems.push(`${id}'s card paints ${painted[0]} faces`);
  if (painted[1] < painted[0]) problems.push(`${id} has fewer faces in flower than without`);
}

// ── WHERE THEY GROW ───────────────────────────────────────────────────────────
// the Reach's own ground and the country round it, and as much prairie a long way off
const REACH = { x: 914, y: 1040 }, AWAY = { x: 840, y: 930 }, HALF = 18;
const tally = (at, biome) => { const n = {}; for (let y = -HALF; y <= HALF; y++) for (let x = -HALF; x <= HALF; x++) for (const p of biome ? floraPlaced(at.x + x, at.y + y, biome) : floraAt(at.x + x, at.y + y)) n[p.id] = (n[p.id] || 0) + 1; return n; };
const here = tally(REACH, 'scrub'), round = tally(REACH), away = tally(AWAY), local = floraSpecies().filter((s) => s.halo === 'scrub');
if (!Object.keys(away).length) problems.push(`nothing at all grows at ${AWAY.x},${AWAY.y}, so it says nothing about the Reach`);
for (const [w, n] of [['on the Reach\'s own ground', here], ['in the country round it', round]]) if (Object.keys(n).length < 18) problems.push(`only ${Object.keys(n).length} species ${w}`);
if (local.length < 12) problems.push(`only ${local.length} species are the Reach's own`);
for (const s of local) if (away[s.id]) problems.push(`${s.id} grows ${away[s.id]} times at ${AWAY.x},${AWAY.y}, a long way from the Reach`);
if (!(here.saguaro > 30)) problems.push(`${here.saguaro || 0} saguaros on the Reach's own ground`);
let low = 0, on = 0;
for (let y = -HALF; y <= HALF; y++) for (let x = -HALF; x <= HALF; x++) {
  const wx = REACH.x + x, wy = REACH.y + y, U = floraUnder(wx, wy, null), P = floraAt(wx, wy);
  low += U.length;
  for (const u of U) if (P.some((p) => Math.hypot(p.ox - u.ox, p.oy - u.oy) < 0.05)) on++;
  if (floraUnder(AWAY.x + x, AWAY.y + y, null).length) { problems.push(`low growth at ${AWAY.x + x},${AWAY.y + y}, a long way from the Reach`); x = y = HALF; }
}
if (low < 1500) problems.push(`${low} low plants round the Reach`);
if (on) problems.push(`${on} low plants stand on a placed one`);
report.push(`${Object.keys(here).length} species and ${Object.values(here).reduce((a, b) => a + b, 0)} plants on the Reach's own ground, ${Object.keys(round).length} species round it, ${low} low ones between them`);

// ── WHAT A FRAME SENDS ────────────────────────────────────────────────────────
const ws = await loadWindshield(), N = 25;
stubCanvas('__desert', 640, 480);
globalThis.performance = { ...globalThis.performance, now: () => 1e6 };
const AIR = Array.from({ length: N }, () => Array.from({ length: N }, () => ({ kind: 'air' })));
Object.assign(ws.RENDER_TUNE, { gl: 1, glFloor: 1, glBay: 1, heroTrees: 1 });
function frame(under, height = 0, off = { x: 0, y: 0 }) {
  let seen = null;
  ws.RENDER_TUNE.understory = under;
  ws.installGLParkTrees(true);
  ws.installGLWorld((_c, _cam, o) => { seen = (o.bay || []).filter((q) => q.tree).map((q) => ({ x: q.x, y: q.y, a: q.a, mesh: q.mesh, bush: q.bush, lod: q.lod, s: q.s })); return null; });
  try { ws.paintWindshield('__desert', { cls: 'truck', variant: 'hauler', phase: 'ground', worldBlend: 1, height, eyeH: 0.12, fovMul: 1.22, hour: 13, weather: 'clear', speed: 0, heading: 0, mapOffset: off, map: AIR, mapCenter: SPOT, wxField: { wind: { kph: 30, dir: 250 } } }); }
  finally { ws.installGLWorld(null); ws.installGLParkTrees(false); }
  return seen || [];
}
// the thickest tile of low growth near the Reach that open ground is
let SPOT = REACH, most = 0;
for (let y = -16; y <= 16; y += 2) for (let x = -16; x <= 16; x += 2) { const n = floraUnder(REACH.x + x, REACH.y + y, null).length; if (n > most) { most = n; SPOT = { x: REACH.x + x, y: REACH.y + y }; } }
const key = (r) => `${r.x.toFixed(3)},${r.y.toFixed(3)}`;
const bare = frame(0), base = new Set(bare.map(key)), full = frame(1), grown = full.filter((r) => !base.has(key(r)));
if (!bare.some((r) => r.mesh)) problems.push('no desert plant is grown near the eye: they all stayed cards');
if (grown.length < 20) problems.push(`the low growth sent ${grown.length} plants round the eye`);
if (grown.some((r) => ![r.x, r.y, r.a, r.s].every(Number.isFinite) || !(r.a > 0 && r.a <= 1))) problems.push('a low plant carries a number that isn\'t one');
const behind = grown.filter((r) => r.y > 1.5);
if (behind.length) problems.push(`${behind.length} low plants are sent from behind the eye`);
const edge = grown.filter((r) => r.a < 1);
if (!edge.length) problems.push('no low plant is part faded, so each comes in all at once at the edge of its reach');
if (frame(1, 4).length > frame(0, 4).length) problems.push('the low growth is sent from the air');
report.push(`a frame at ${SPOT.x},${SPOT.y}: ${bare.length} placed plants grown, ${grown.length} low ones, ${edge.length} of them part faded, ${full.filter((r) => r.mesh && !r.lod).length} desert plants in full`);

if (REPORT || problems.length) for (const r of report) console.log('  ' + r);
if (problems.length) { console.error('✗ desert-plants'); for (const p of problems) console.error('  · ' + p); process.exit(1); }
console.log(`✓ desert-plants: ${DESERT_KINDS.length} plants grown alike at the size of their cards, ${Object.keys(here).length} species round the Reach, and ${grown.length} low ones near the eye`);
process.exit(0);
