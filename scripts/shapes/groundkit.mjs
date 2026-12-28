// groundkit: the grass and stones that stand on open ground (gl/ground-kit.js, RENDER_TUNE.glGroundKit), and the shade a
// tree throws on them (gl/tree-shade.js).
//
//   node scripts/shapes/groundkit.mjs
//
// The GPU places every blade, so no headless harness sees one. This holds what can go wrong in silence:
//
//   1. Every natural ground says what it grows, and nothing that isn't natural ground does.
//   2. The mask: nothing grows on a building, a road, a mark or a park's paving, and a lawn's stripes are the way it's mown.
//   3. Grass and floor ask one question: the same shares, the same bend of the coast, the same tints of the turf.
//   4. The mesh: any length of it is an even scatter of the patch, and its indices fit in 16 bits.
//   5. The patches: none in view and in reach is left out, and none draws less of the mesh than the shader would show, or
//      blades would blink out as you walk. On a hill as on the flat.
//   6. The switch: 0, a phone and an eye in the air all draw nothing, and the painted turf stays as it was.
//   7. Whose feet bend it: the trail behind a walker, and it's gone soon after they stop.
//   8. The comic line: none unless the look asks for it, on a few tufts, and thinner than the blade it's on.
//   9. A tree's shade is the size of the tree's own, near and far.
//
// No browser, no database, and it writes nothing.
import { readFileSync } from 'node:fs';
import { loadWindshield } from './dom-stub.mjs';
import { GROUND_GROWS, KEEP, PATCH, TUFTS, STONES, REACH, EYE_MAX, FEET, groundKitMask, groundKitFeet, groundKitMesh, groundKitPatches, keepAt, LEVELS, FAR_LEVEL, createGroundKitLayer } from '../../client/game/js/panels/gl/ground-kit.js';
import { GROUND_BLEND } from '../../client/shared/ground-palette.js';
import { viewProjMatrix, mat4f } from '../../client/game/js/panels/gl/camera.js';
import { TREE_SHADE, treeShade } from '../../client/game/js/panels/gl/tree-shade.js';
import { buildPropCasters, createTreeCasters } from '../../client/game/js/panels/gl/propshadow.js';
import { growTree, TREE_STRIDE } from '../../client/game/js/panels/gl/tree-kit.js';

const ws = await loadWindshield();
const read = (f) => readFileSync(new URL('../../client/game/js/panels/' + f, import.meta.url), 'utf8');
const problems = [], ok = (cond, msg) => { if (!cond) problems.push(msg); };
let s = 7; const rnd = () => { s = Math.imul(s ^ (s >>> 15), 0x2C1B3C6D); s = Math.imul(s ^ (s >>> 12), 0x297A2D39); return ((s ^= s >>> 15) >>> 0) / 4294967296; };

// ── 1. WHAT GROWS WHERE ──────────────────────────────────────────────────────
for (const k of Object.keys(GROUND_BLEND)) ok(k in GROUND_GROWS, `'${k}' is natural ground (GROUND_BLEND) with no GROUND_GROWS row: it would grow what unplaced wildland does.`);
for (const [k, [tall, thick, stony, dry]] of Object.entries(GROUND_GROWS)) {
  ok(k in GROUND_BLEND, `GROUND_GROWS has '${k}', which is no natural ground.`);
  ok(tall >= 0 && tall <= 0.5 && [thick, stony, dry].every((v) => v >= 0 && v <= 1), `${k}: ${[tall, thick, stony, dry]} is out of range.`);
}
ok(GROUND_GROWS.park[0] < GROUND_GROWS.parkland[0] && GROUND_GROWS.park[2] === 0, 'a mown park grows as tall as open parkland, or has stones on its lawn.');

// ── 2. THE MASK ──────────────────────────────────────────────────────────────
{
  const cells = [
    [{ biome: 'parkland' }, KEEP.all, 0], [{ biome: 'parkland', bt: 'shop' }, KEEP.none, 0], [{ biome: 'parkland', road: 1 }, KEEP.none, 3],
    [{ biome: 'parkland', mark: 'camp' }, KEEP.none, 0], [{ biome: 'redrock', cf: 'n' }, KEEP.all, 0], [null, KEEP.none, 0],
    [{ biome: 'park', pf: 'path', seed: 2 }, KEEP.walkEast, 2], [{ biome: 'park', pf: 'path', seed: 5 }, KEEP.walkNorth, 1], [{ biome: 'park', pf: 'statue', seed: 1 }, KEEP.none, 1],
  ];
  const seedAt = (x, y) => { const c = cells[(y - 40) * 3 + (x - 90)][0]; return c && c.seed || 0; };
  const pf = { path: 4, statue: 9 }, map = [0, 1, 2].map((y) => [0, 1, 2].map((x) => cells[y * 3 + x][0]));
  const run = (raised) => groundKitMask(map, 3, 91, 41, (_seed, f) => pf[f], seedAt, raised), m = run(true);
  cells.forEach(([c, want, mow], i) => ok(m[i * 2] === want && (!c || m[i * 2 + 1] === mow), `the mask gives ${JSON.stringify(c)} ${m[i * 2]},${m[i * 2 + 1]}, not ${want},${mow}.`));
  ok(run(false)[4 * 2] === KEEP.none, 'with the cliffs drawn as models (groundZ 0), grass still grows through them.');
  // a slum's dirt street is open ground, with no road's edge for the line to follow; the paved road beside it isn't
  const lanes = groundKitMask([[{ road: 1, dirt: 1 }, { road: 1 }]].concat([[null, null]]), 2, 0, 0, () => 0, () => 0, true, (c) => !!c.dirt);
  ok(lanes[0] === KEEP.all && lanes[1] === 0 && lanes[2] === KEEP.none && lanes[3] === 3, `a dirt street and a paved one mask as ${[...lanes.slice(0, 4)]}: stones belong on the first alone.`);
  // the stripes are mownBlocks', and the seed that picks a walk's way is drawParkTile's
  const w = read('windshield.js');
  ok(/const across = \(seed & 1\) === 1;\s*\n\s*const lit = night/.test(w) && /const across = \(seed & 2\) === 2;/.test(w), "windshield.js mownBlocks or the park's walk picks its way by another bit of the seed than groundKitMask reads.");
  ok(/tx = across \? 0\.28 : -0\.30, ty = across \? -0\.30 : 0\.28/.test(w), "a park walk's tree pit has moved: ground-kit.js keeps blades out of the old place.");
}

// ── 3. ONE RULE ──────────────────────────────────────────────────────────────
{
  const kit = read('gl/ground-kit.js'), floor = read('gl/floor.js');
  for (const g of ['GROUND_SHARES_GLSL', 'COAST_GLSL', 'GROUND_HEIGHT_GLSL', 'VNOISE_T_GLSL']) ok(kit.includes('${' + g + '}') && floor.includes('${' + g + '}'), `the grass and the floor don't both take ${g}: they'd part along every seam.`);
  ok(!/vec4 groundShares\(/.test(kit), 'ground-kit.js has its own copy of groundShares.');
  // the turf's dry and lush patches, which the floor works out in gwx, gwy and the blades in aw
  for (const [f, k] of [['gwx * 0.37 + 1.1, gwy * 0.37 + 8.3', 'aw.x * 0.37 + 1.1, aw.y * 0.37 + 8.3'], ['gwx * 0.83 - 3.7, gwy * 0.83 + 2.1', 'aw.x * 0.83 - 3.7, aw.y * 0.83 + 2.1'], ['vec3(1.36, 1.14, 0.66), dryP * 0.70', 'vec3(1.36, 1.14, 0.66)'], ['vec3(0.70, 0.86, 0.80), lushP * 0.60', 'vec3(0.70, 0.86, 0.80)']])
    ok(floor.includes(f) && kit.includes(k), `the floor tints its turf by '${f}' and the blades don't: green grass on straw-coloured ground.`);
}

// ── 4. THE MESH ──────────────────────────────────────────────────────────────
for (const stones of [false, true]) {
  const m = groundKitMesh(stones), n = stones ? STONES : TUFTS, what = stones ? 'stones' : 'grass', verts = m.v.length / 6;
  ok(verts <= 65536, `${what}: ${verts} corners, over what a 16-bit index reaches.`);
  ok(m.i.length === m.parts * m.per && m.i.every((i) => i < verts), `${what}: its indices don't add up.`);
  const each = m.parts / (n * n);
  ok(Number.isInteger(each), `${what}: ${m.parts} in ${n * n} cells.`);
  for (const share of [1 / 12, 1 / 4, 1 / 2, 1]) {
    const q = [0, 0, 0, 0], k = Math.ceil(m.parts * share);
    for (let p = 0; p < k; p++) { const o = m.i[p * m.per] * 6; q[(m.v[o] >= n / 2 ? 1 : 0) + (m.v[o + 1] >= n / 2 ? 2 : 0)]++; }
    if (k >= 200) ok(Math.min(...q) > k / 4 * 0.75, `${what}: the first ${k} of the mesh fall ${q} by quarter: a patch further off would thin on one side.`);
  }
  let last = -1; for (let p = 0; p < m.parts; p++) { const r = m.v[m.i[p * m.per] * 6 + 4]; if (r < last) { ok(false, `${what}: the mesh isn't in rank order.`); break; } last = r; }
  if (!stones) ok(m.far && m.far.length === m.parts * 3 && m.far.every((i, k) => m.v[i * 6 + 4] === m.v[m.i[Math.floor(k / 3) * m.per] * 6 + 4]), "grass: the far blades aren't the near ones in the same order.");
}

// ── 5. THE PATCHES ───────────────────────────────────────────────────────────
{
  const n = 41, half = 20, mask = new Uint8Array(n * n * 2).fill(255), W = 1280, H = 720, FL = 640;
  const mesh = groundKitMesh(false), tris = (out) => out.runs.reduce((a, r) => a + r.n * Math.ceil(mesh.parts * r.lv / LEVELS) * (r.lv <= FAR_LEVEL ? 1 : 3), 0);
  let missed = 0, short = 0, seen = 0, flat = 0, onHill = 0;
  for (let t = 0; t < 60; t++) {
    const hdg = rnd() * 6.283, hill = t % 3 === 2 ? 0.3 + rnd() * 1.5 : 0, eye = [rnd() - 0.5, rnd() - 0.5, hill + 0.03 + rnd() * rnd()], pitch = (rnd() - 0.3) * 0.6;
    const cam = { W, H, FL, depth: FL, EH: eye[2], sinh: Math.sin(hdg), cosh: Math.cos(hdg), back: 0, fx: eye[0], fy: eye[1], horizonY: H / 2, cx: W / 2, pitch };
    const vp = mat4f(viewProjMatrix(cam, H)); if (!vp.every(Number.isFinite)) { ok(false, 'the test camera makes no matrix, so nothing is culled.'); break; }
    const wc = [1000 + Math.floor(rnd() * 50), 900];
    const d = { n, wcx: wc[0], wcy: wc[1], mask, under: hill, slopes: hill > 0 };
    for (const R of [REACH.tufts, REACH.stones]) {
      const out = groundKitPatches(d, eye, vp, R), at = new Map();
      for (const r of out.runs) for (let i = r.at; i < r.at + r.n; i++) at.set(out.data[i * 4] + ',' + out.data[i * 4 + 1], r.lv / LEVELS);
      if (R === REACH.tufts) { if (hill) onHill = Math.max(onHill, tris(out)); else flat = Math.max(flat, tris(out)); }
      for (let i = 0; i < 400; i++) {
        const a = rnd() * 6.283, q = rnd() * R.far, x = eye[0] + Math.cos(a) * q, y = eye[1] + Math.sin(a) * q, z = hill + (hill ? (rnd() - 0.5) * 0.4 : 0);
        const c = [0, 1, 2, 3].map((k) => vp[k] * x + vp[4 + k] * y + vp[8 + k] * z + vp[12 + k]);
        if (c[3] <= 0.02 || Math.abs(c[0]) > c[3] || Math.abs(c[1]) > c[3]) continue;
        const dist = Math.hypot(q, eye[2] - hill), keep = keepAt(dist, R);
        if (dist >= R.far || keep < 0.004) continue;
        seen++;
        const lv = at.get(Math.floor((x + wc[0]) / PATCH) + ',' + Math.floor((y + wc[1]) / PATCH));
        if (lv == null) missed++; else if (lv < keep - 1e-6) short++;
      }
    }
  }
  ok(seen > 4000, `only ${seen} points were in view: this isn't testing the cull.`);
  ok(!missed, `${missed} of ${seen} points in view and in reach have no patch: bare squares at the edge of the frame.`);
  ok(!short, `${short} of ${seen} points draw less of the mesh than the shader shows there: blades blink out as you walk.`);
  // 0.4 ms of a desktop GPU at 1080p with 253,000 triangles in view (2026-12-25). A hill's patches are listed with slack.
  ok(flat < 340000, `a view on the flat draws ${flat} triangles of grass, over 340,000.`);
  ok(onHill < 560000, `a view on a hill draws ${onHill} triangles of grass, over 560,000.`);
  ok(half / 2 > REACH.tufts.far, 'the reach is past the map window.');
  mask.fill(0); ok(groundKitPatches({ n, wcx: 0, wcy: 0, mask, under: 0 }, [0, 0, 0.1], mat4f(viewProjMatrix({ W, H, FL, depth: FL, EH: 0.1, sinh: 0, cosh: 1, back: 0, fx: 0, fy: 0, horizonY: 360, cx: 640 }, H)), REACH.tufts).n === 0, 'patches are listed on ground where nothing grows.');
}

// ── 6. THE SWITCH ────────────────────────────────────────────────────────────
{
  const w = read('windshield.js'), fl = read('gl/floor.js');
  ok(ws.RENDER_TUNE.glGroundKit > 0 && ws.PHONE_TIER.glGroundKit === 0, 'the grass should be on, and off on a phone.');
  ok(/groundKit: groundKitFrame\(/.test(w) && /if \(!\(RENDER_TUNE\.glGroundKit > 0\)/.test(w), 'FLOOR_STATE no longer carries groundKit, or the switch no longer empties it.');
  ok(/uniform1f\(loc\.stand, s\.groundKit \? s\.groundKit\.stand : 0\)/.test(fl), 'the floor quiets its painted turf with no blades standing on it.');
  let draws = 0;
  const real = { getUniformLocation: (_p, n) => ({ n }), getAttribLocation: () => 0, getShaderParameter: () => true, getProgramParameter: () => true, getShaderInfoLog: () => '', getProgramInfoLog: () => '', isContextLost: () => false,
    createShader: () => ({}), createProgram: () => ({}), createVertexArray: () => ({}), createTexture: () => ({}), createBuffer: () => ({}), drawElementsInstanced: () => { draws++; } };
  const gl = new Proxy({}, { get: (_t, k) => typeof k !== 'string' ? undefined : k in real ? real[k] : /^[A-Z][A-Z0-9_]*$/.test(k) ? k.length : () => {} });
  const layer = createGroundKitLayer(gl), n = 41, mask = new Uint8Array(n * n * 2).fill(255);
  const cam = { W: 1280, H: 720, FL: 640, depth: 640, EH: 0.1, sinh: 0, cosh: 1, back: 0, fx: 0, fy: 0, horizonY: 360, cx: 640 }, d = { n, wcx: 900, wcy: 900, mask, under: 0, slopes: false, stand: 1, wind: [1, 0, 0.2, 5], sun: [0.5, 0, 0.8], day: 1, shade: 0.3 };
  const st = { hor: [0.5, 0.6, 0.7], nm: 1, hz: 0.1, hazeMax: 0.5, depth: 640, sinh: 0, cosh: 1 }, lut = { tex: {}, tex1: {}, tex2: {}, tex3: {}, tex4: {}, mh: n };
  ok(layer.draw(cam, d, st, 720, { lut, eye: [0, 0, 0.1] }) > 0 && draws > 0, 'the layer draws nothing on open grass at walking height.');
  for (const [why, o] of [['with no tables from the floor', { lut: null, eye: [0, 0, 0.1] }], ["with another window's tables", { lut: { ...lut, mh: 33 }, eye: [0, 0, 0.1] }], ['from the air', { lut, eye: [0, 0, EYE_MAX + 0.1] }]]) { draws = 0; layer.draw(cam, d, st, 720, o); ok(!draws, `the layer draws ${why}.`); }
}

// ── 7. FEET ──────────────────────────────────────────────────────────────────
{
  const trails = new Map(), at = (o, i) => Array.from(o.at.subarray(i * 4, i * 4 + 4)), len = (o) => { const a = at(o, 0); return Math.hypot(a[0] - a[2], a[1] - a[3]); };
  let t = 1000, x = 900.2, o = groundKitFeet(trails, [{ t: 'a', x, y: 900 }], t, 900, 900);
  ok(o.n === 1 && len(o) === 0 && Math.abs(at(o, 0)[0] - 0.2) < 1e-4, 'somebody just arrived has a trail behind them already, or stands in the wrong place.');
  // two seconds at a walk, 1.5 m a second, sixty frames each
  for (let i = 0; i < 120; i++) { t += 1000 / 60; x += 1.5 / 18 / 60; o = groundKitFeet(trails, [{ t: 'a', x, y: 900 }], t, 900, 900); }
  const walk = len(o);
  ok(walk * 18 > 0.5 && walk * 18 < 2.2 && at(o, 0)[2] < at(o, 0)[0], `a walker's trail is ${(walk * 18).toFixed(2)} m long, or runs ahead of them.`);
  // the same walk at thirty frames a second leaves the same trail
  { const tr = new Map(); let u = 1000, X = 900.2, p = null; for (let i = 0; i <= 60; i++) { p = groundKitFeet(tr, [{ t: 'a', x: X, y: 900 }], u, 900, 900); u += 1000 / 30; X += 1.5 / 18 / 30; } ok(Math.abs(len(p) - walk) * 18 < 0.06, `a trail is ${(len(p) * 18).toFixed(2)} m at 30 frames a second and ${(walk * 18).toFixed(2)} at 60.`); }
  // the window recentres a tile over: the trail moves with it
  const a = at(o, 0), b = at(groundKitFeet(trails, [{ t: 'a', x, y: 900 }], t, 901, 900), 0);
  ok(Math.abs(a[0] - b[0] - 1) < 1e-4 && Math.abs(a[2] - b[2] - 1) < 1e-4, 'a recentre leaves the trail behind.');
  for (let i = 0; i < 240; i++) { t += 1000 / 60; o = groundKitFeet(trails, [{ t: 'a', x, y: 900 }], t, 900, 900); }
  ok(len(o) * 18 < 0.15, `four seconds after they stopped there's ${(len(o) * 18).toFixed(2)} m of trail left: the grass never stands up again.`);
  o = groundKitFeet(trails, [{ t: 'a', x: x + 5, y: 900 }], t + 16, 900, 900);
  ok(len(o) === 0, 'a jump across the map draws a track the whole way.');
  o = groundKitFeet(trails, Array.from({ length: 30 }, (_, i) => ({ t: 'p' + i, x: 900 + i * 0.01, y: 900 })), t, 900, 900);
  ok(o.n === FEET && o.at.length === FEET * 4, `a crowd of thirty sends ${o.n} pairs of feet, not ${FEET}.`);
  groundKitFeet(trails, Array.from({ length: 40 }, (_, i) => ({ t: 'q' + i, x: 900, y: 900 })), t + 99999, 900, 900);
  ok(trails.size <= FEET * 4 + FEET, `${trails.size} people are still remembered after they've gone.`);
  const kit = read('gl/ground-kit.js'), w = read('windshield.js');
  ok(/feet: groundKitFeet\(GROUND_TRAILS, groundKitFolk\(v,/.test(w) && /near\.unshift\(\{ t: '@own', x: v\.walker\.x/.test(w), 'the frame no longer carries whose feet are on the ground, yours first.');
  ok(FEET <= 8 && kit.includes('uniform vec4 uFeet[${FEET}]') && kit.includes('i < ${FEET}'), 'the shader and the list no longer agree how many feet there are, or there are more than eight.');
}

// ── 8. THE COMIC LINE ────────────────────────────────────────────────────────
{
  const kit = read('gl/ground-kit.js');
  ok(/drawGroundKit\(camAt, opts\.floor, cssH, \{[^}]*ink: opts\.glInk \|\| 0/.test(read('gl/world.js')) && /uniform1f\(loc\.uLine, opts\.ink > 0 \? /.test(kit), "the grass no longer hears whether the look has ink, or draws its line without it.");
  ok(/lw = min\(lw, hw \/ px \* 0\.\d+\)/.test(kit), "a blade's line isn't held to a share of its width: thin blades go to black scratches.");
  ok(/vTip = mix\(vTip, base \* 1\.\d+, clamp\(dark/.test(kit), 'a blade in the shade goes darker than the ground it stands on: black specks where the ground has no shadow of its own.');
  ok(/if \(vE\.z > 0\.05\) \{/.test(kit), 'a blade with no line still works one out.');
  const few = /mix\(1\.0, (0\.\d+) \+ (0\.\d+) \* smoothstep\([^)]*fine\)/.exec(kit);
  ok(few && +few[1] + +few[2] <= 0.15, `up to ${few ? Math.round((+few[1] + +few[2]) * 100) : '?'} tufts in a hundred carry the line: a lawn goes black.`);
}

// ── 9. A TREE'S SHADE ────────────────────────────────────────────────────────
// The triangles are limited because every tree in the shadow map is written again each frame: 260 firs round the eye take
// 0.4 ms of CPU at 628 near and 56 far (2026-12-25).
// Square metres of ground a shape shades with the sun half way up, on a grid of 0.15 m.
const shadeOf = (v, stride, r) => {
  const N = Math.ceil(r / 0.15), W = N * 3, g = new Uint8Array(W * N * 2), px = (o) => [(v[o] + v[o + 2] + r) / 0.15, (v[o + 1] + r) / 0.15];
  for (let i = 0; i + stride * 3 <= v.length; i += stride * 3) {
    const [a, b, c] = [px(i), px(i + stride), px(i + stride * 2)];
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0]))), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(N * 2 - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    const e = (p, q, x, y) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const A = e(a, b, x + 0.5, y + 0.5), B = e(b, c, x + 0.5, y + 0.5), C = e(c, a, x + 0.5, y + 0.5); if ((A >= 0 && B >= 0 && C >= 0) || (A <= 0 && B <= 0 && C <= 0)) g[y * W + x] = 1; }
  }
  let k = 0; for (const x of g) k += x; return k * 0.15 * 0.15;
};
const shades = [];
for (let v = 0; v < Object.keys(TREE_SHADE).length; v++) {
  const S = TREE_SHADE[v], G = growTree(v, 1), r = Math.max(S.r, G.crown || 0) * 1.3, own = shadeOf(G.data, TREE_STRIDE, r);
  for (const [lod, name] of [[0, 'near'], [1, 'far']]) {
    const t = treeShade(v, lod), a = shadeOf(t, 3, r), tris = t.length / 9;
    ok(a > own * 0.6 && a < own * 1.5, `tree ${v}'s ${name} shade is ${a.toFixed(1)} m2 and the tree's own ${own.toFixed(1)}.`);
    ok(tris <= (lod ? 64 : 640), `tree ${v}'s ${name} shade is ${tris} triangles, drawn every frame for every tree in the shadow map.`);
    ok(treeShade(v, lod) === t, `tree ${v}'s ${name} shade is built again each time it's asked for.`);
    if (!lod) shades.push((a / own).toFixed(2));
  }
  let top = 0; for (let i = 2; i < G.data.length; i += TREE_STRIDE) if (G.data[i] > top) top = G.data[i];
  ok(Math.abs(S.top - top) < top * 0.2, `tree ${v} grows to ${top.toFixed(1)} m and its shade's shape to ${S.top}.`);
}

// A tree's shade stays on the GPU: once its shape is there a frame sends six floats a tree, and nothing of it goes into the
// frame's own buffer. Copied in, it was 12% of what a walk on Marrow Street wrote (scripts/perf/footwork.mjs).
{
  let sent = 0, drawn = 0;
  const fns = { getProgramParameter: () => 1, getShaderParameter: () => 1, bufferSubData: (t, off, d, src, len) => { sent += len; }, bufferData: (t, d) => { if (typeof d !== 'number') sent += d.length; },
    drawArraysInstanced: (m, a, verts, n) => { drawn += n; } };
  const gl = new Proxy({}, { get: (o, k) => fns[k] || (typeof k === 'string' && k === k.toUpperCase() ? 1 : () => ({})) });
  const T = createTreeCasters(gl), buf = { data: new Float32Array(64) }, box = { x0: -5, x1: 5, y0: -5, y1: 5, z0: 0, z1: 1.4 };
  const wood = Array.from({ length: 20 }, (_, i) => ({ tree: 1, v: i % 3, x: i % 5, y: i % 4, z: 0, s: 0.06, h: i, a: 1, d: 0.5 }));
  const frame = () => { sent = drawn = 0; T.begin(); const n = buildPropCasters(buf, box, { solids: [wood], trees: T }); T.send(); T.draw(new Float32Array(16)); return n; };
  frame();
  const n = frame();
  ok(n.verts === 0 && n.solids === 20, `the frame's own shadow buffer took ${n.verts} corners of 20 trees.`);
  ok(sent === 120 && drawn === 20, `20 trees' shade sent ${sent} floats on its second frame and drew ${drawn} trees; it should be 120 and 20.`);
  ok(buildPropCasters(buf, box, { solids: [wood] }).verts > 20000, 'with no tree layer the trees should go into the buffer with the rest, or a machine that can\'t make one has no tree shadows.');
}

if (problems.length) { console.error('✗ groundkit:\n  - ' + problems.join('\n  - ')); process.exit(1); }
console.log(`✓ groundkit: ${Object.keys(GROUND_GROWS).length} grounds, grass stops where the floor's turf does, no patch in view is missed or cut short, it stands up again behind whoever walks it, and a tree's shade is ${shades.join(', ')} of its own.`);
