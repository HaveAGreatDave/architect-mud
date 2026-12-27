// groundblend: where two natural grounds meet on the GLASS floor (RENDER_TUNE.glGroundBlend).
//
//   node scripts/shapes/groundblend.mjs
//
// The floor deals each point of a seam to the higher ground (groundShares in gl/floor.js), off a plane that says how
// each tile's ground meets the next (GROUND_BLEND in client/shared/ground-palette.js). No headless harness sees the
// picture, so this checks what can go wrong in silence:
//
//   1. The table: every natural biome has a row, and its numbers fit the bytes and the shader's 21 rows.
//   2. The plane: water and paving are marked as not natural, or the waterline and a slab's edge would break up.
//   3. The shares: they sum to 1, a tile owns its own middle, and a tap with no weight gets nothing (that last one is
//      what stops the ground jumping where the four taps change).
//   4. The switch is written every frame, and a caller with no plane gets the seams as they were.
//   5. The grounds' own textures (RENDER_TUNE.glGroundTex, families.js GROUND): each tiles, keeps its ground's colour,
//      sits level, leans against its height, and carries nothing broad enough to read as a repeat from the air. The
//      floor turns them by whole numbers a tile, and takes their light back through the same turn.
//
// No browser, no database, and it writes nothing.
import { readFileSync } from 'node:fs';
import { loadWindshield } from './dom-stub.mjs';
import { createFloorLayer } from '../../client/game/js/panels/gl/floor.js';
import { BIOME_GROUND, GROUND_BLEND, GROUND_BLEND_BYTES, GROUND_LAYERS, groundBlendRow } from '../../client/shared/ground-palette.js';
import { GROUND_FAMILIES, paintFamily } from '../../client/game/js/panels/gl/core/detail/families.js';

const ws = await loadWindshield();
const problems = [], broad = [], BROAD = 0.085;   // ash with its drifts painted in was 0.109, and repeated for all to see
const ok = (cond, msg) => { if (!cond) problems.push(msg); };

// ── 1. THE TABLE ──────────────────────────────────────────────────────────────
// Not natural ground: water and paving keep their own edges, and a city district stands on concrete (cityConcrete).
const NOT_NATURAL = new Set(['water', 'hotspring', 'asphalt', 'concrete', 'pier', 'airport',
  'docks', 'ruins', 'oldcoldwater', 'industrial', 'infra', 'freight', 'marquee', 'citycore', 'uptown', 'civic']);
// Ground the wildlands colour field uses that no placed tile is filed as.
const FIELD_ONLY = new Set(['scree']);
for (const b of Object.keys(BIOME_GROUND)) {
  if (NOT_NATURAL.has(b) || FIELD_ONLY.has(b)) continue;
  ok(b in GROUND_BLEND, `'${b}' has a ground colour and no GROUND_BLEND row: it would meet its neighbours as unplaced wildland.`);
}
const keys = Object.keys(GROUND_BLEND);
ok(keys[0] === 'wild' && groundBlendRow(undefined) === 0, 'row 0 must be the unplaced wildlands: a tile with no row reads it.');
ok(keys.length <= 21, `${keys.length} rows: past 21 two grounds break up in the same direction (the shader turns by 2.4 radians a row).`);
for (const k of keys) {
  const [rise, soft, tex] = GROUND_BLEND[k];
  ok(GROUND_LAYERS.includes(tex), `${k}: its texture '${tex}' is no GROUND_LAYERS name.`);
  ok(Math.abs(rise) <= 0.3 && soft >= 0 && soft <= 1, `${k}: rise ${rise} or softness ${soft} is out of range.`);
}

// ── 2. THE PLANE ──────────────────────────────────────────────────────────────
{
  const turf = [0, 0, 0, 0, 1, 1, 0], rock = [0, 0, 0, 0, 0, 1, 0], water = [0, 0, 0, 1, 0, 1, 0], slab = [0, 0, 0, 0, 0, 1, 1], wild = [0, 0, 0, 0, 0, 1];
  turf[12] = groundBlendRow('parkland'); rock[12] = groundBlendRow('redrock'); slab[12] = groundBlendRow('park');
  const p = ws.floorLutBytes([[turf, rock, water], [slab, wild, null], [turf, rock, water]], 3, 0, 0, null);
  ok(p.lut4 && p.lut4.length === 36, 'floorLutBytes hands the floor no blend plane.');
  if (p.lut4) {
    const at = (i) => Array.from(p.lut4.slice(i * 4, i * 4 + 4));
    ok(at(0).join() === GROUND_BLEND_BYTES[turf[12]].join(), `turf packed as ${at(0)}.`);
    ok(at(1)[0] === rock[12] && at(1)[3] === 128 + GROUND_LAYERS.indexOf('soil'), `redrock packed as ${at(1)}.`);
    ok(at(2)[3] === 0, 'a water tile is marked as natural ground: the waterline would break up and leave the sea mesh.');
    ok(at(3)[3] === 0, "a paved tile is marked as natural ground: a slab's edge would break up.");
    ok(at(4)[0] === 0 && at(4)[3] >= 128, `unplaced wildland packed as ${at(4)}.`);
    ok(at(5)[3] === 0, 'an empty tile is marked as natural ground.');
  }
}

// ── 3. THE SHARES ─────────────────────────────────────────────────────────────
// groundShares in JS, with its numbers read out of the shader so the two can't drift.
const src = readFileSync(new URL('../../client/game/js/panels/gl/floor.js', import.meta.url), 'utf8');
const body = src.slice(src.indexOf('vec4 groundShares('), src.indexOf('return b / max(dot(b'));
const num = (re, what) => { const m = re.exec(body); if (!m) { problems.push(`groundShares no longer has ${what} where this gate reads it.`); return NaN; } return +m[1]; };
const CAP = num(/clamp\(h, -([\d.]+), [\d.]+\)/, 'its height cap'), CAP2 = num(/clamp\(h, -[\d.]+, ([\d.]+)\)/, 'its height cap');
const RAMP = num(/min\(W \* ([\d.]+), 1\.0\)/, 'its ramp'), G0 = num(/give = ([\d.]+) \+/, 'its give'), GS = num(/dot\(w, soft\) \* ([\d.]+)/, 'its softness');
function shares(w, id, h, soft, fp) {
  const W = id.map((k) => w.reduce((s, x, i) => s + (id[i] === k ? x : 0), 0));
  if (Math.max(...W) > 0.999) return w;
  const s = W.map((x, i) => x + Math.max(-CAP, Math.min(CAP2, h[i])) * Math.min(x * RAMP, 1));
  const top = Math.max(...s) - (G0 + soft.reduce((a, x, i) => a + x * w[i], 0) * GS + fp * 3);
  const b = s.map((x, i) => Math.max(x - top, 0) * w[i] / Math.max(W[i], 1e-4)), sum = b.reduce((a, x) => a + x, 0);
  return b.map((x) => x / Math.max(sum, 1e-5));
}
ok(CAP < 0.5 && CAP2 < 0.5, `the height cap is ${CAP}/${CAP2}: at 0.5 a tile can lose its own middle to its neighbour.`);
{
  let s = 12345;
  const r = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) / 16777216; };
  let badSum = 0, badMiddle = 0, badZero = 0, square = 0;
  for (let t = 0; t < 20000; t++) {
    const x = r(), y = r(), w = [(1 - x) * (1 - y), x * (1 - y), (1 - x) * y, x * y];
    // a ground has one height at a point, whichever of the four tiles it's on
    const id = w.map(() => Math.floor(r() * 3)), hOf = [0, 1, 2].map(() => (r() - 0.5) * 2), sOf = [0, 1, 2].map(() => r() * 0.3);
    const h = id.map((k) => hOf[k]), soft = id.map((k) => sOf[k]);
    const sh = shares(w, id, h, soft, 0);
    if (Math.abs(sh.reduce((a, b) => a + b, 0) - 1) > 1e-6 || sh.some((v) => !(v >= 0))) badSum++;
    // the middle of tile 00, whatever the heights: it keeps all of it
    const m = shares([0.97, 0.015, 0.0148, 0.0002], [0, 1, 1, 2], [-1, 1, 1, 1], soft, 0);
    if (m[0] < 0.999) badMiddle++;
    // on the line between two tiles' middles the other two have no weight, and nothing to show
    const e = shares([1 - x, x, 0, 0], id, h, soft, 0);
    if (e[2] !== 0 || e[3] !== 0) badZero++;
  }
  // level heights: a lone tile is rounded off, not a square (three tiles of one ground count together)
  const c = shares([0.36, 0.24, 0.24, 0.16], [0, 1, 1, 1], [0, 0, 0, 0], [0, 0, 0, 0], 0);
  if (c[0] > 0.01) square++;
  ok(!badSum, `${badSum} of 20000 seams don't sum to 1: the ground there is darker or brighter than its colours.`);
  ok(!badMiddle, `${badMiddle} of 20000 tiles lost their own middle.`);
  ok(!badZero, `${badZero} of 20000 taps with no weight took a share: the ground jumps at a tile's centre line.`);
  ok(!square, 'a lone tile holds a corner three tiles of another ground outweigh: patches are square again.');
}

// ── 4. THE SWITCH ─────────────────────────────────────────────────────────────
{
  const names = new Map(), wrote = new Map();
  const real = {
    getUniformLocation: (_p, n) => { const t = { n }; names.set(t, n); return t; },
    getAttribLocation: () => 0, getShaderParameter: () => true, getProgramParameter: () => true,
    getShaderInfoLog: () => '', getProgramInfoLog: () => '', isContextLost: () => false,
    createShader: () => ({}), createProgram: () => ({}), createVertexArray: () => ({}), createTexture: () => ({}), createBuffer: () => ({}),
  };
  const gl = new Proxy({}, { get(_t, k) {
    if (typeof k !== 'string') return undefined;
    if (k in real) return real[k];
    if (/^[A-Z][A-Z0-9_]*$/.test(k)) return k.length;
    if (k.startsWith('uniform')) return (loc, ...v) => { if (names.has(loc)) wrote.set(names.get(loc), v[0]); };
    return () => {};
  } });
  const floor = createFloorLayer(gl);
  const base = { n: 4, lut0: new Uint8Array(64), lut1: new Uint8Array(64), hor: [0, 0, 0], fogCol: [0, 0, 0] }, lut4 = new Uint8Array(64);
  floor.draw({ ...base, lut4, blend: 1 });
  ok(wrote.get('uBlend') === 1 && wrote.has('uLut4'), 'the floor never turns the blend on.');
  floor.draw({ ...base, lut4, blend: 0 });
  ok(wrote.get('uBlend') === 0, 'glGroundBlend 0 did not reach the shader.');
  wrote.set('uBlend', 9);
  ok(wrote.get('uGTexK') === 0 && wrote.has('uGTex'), 'with no textures asked for, the array\'s unit must still be set and its strength 0.');
  floor.draw({ ...base });
  ok(wrote.get('uBlend') === 0, 'a caller with no blend plane left the switch where the last frame had it.');
  const w = readFileSync(new URL('../../client/game/js/panels/windshield.js', import.meta.url), 'utf8');
  ok(/blend:\s*TUNE\.glGroundBlend/.test(w), 'FLOOR_STATE no longer carries glGroundBlend.');
  ok(/\[12\]\s*=\s*groundBlendRow\(/.test(w), 'groundLUT no longer files a tile under its GROUND_BLEND row.');
}

// ── 5. THE TEXTURES ───────────────────────────────────────────────────────────
{
  const N = 128, E = 8;
  for (const f of GROUND_FAMILIES) {
    const { a } = paintFamily(f, N), at = (x, y, c) => a[(((y + N) % N) * N + ((x + N) % N)) * 4 + c];
    const m = [0, 0, 0, 0]; for (let i = 0; i < a.length; i++) m[i & 3] += a[i] / (N * N);
    ok(Math.abs(m[0] - 128) < 1.3, `${f}: its tone averages ${m[0].toFixed(1)}, not 128: the ground changes colour as it comes near.`);
    ok(Math.abs(m[3] - 127.5) < 2, `${f}: its height averages ${m[3].toFixed(1)}, not 127.5: it would win or lose every seam.`);
    ok(Math.abs(m[1] - 128) < 1.5 && Math.abs(m[2] - 128) < 1.5, `${f}: it leans one way overall, so a field of it brightens toward the sun.`);
    let seam = 0, inner = 0, agree = 0, lean = 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const dx = Math.abs(at(x + 1, y, 3) - at(x, y, 3)), dy = Math.abs(at(x, y + 1, 3) - at(x, y, 3));
      if (x === N - 1) seam += dx; else inner += dx; if (y === N - 1) seam += dy; else inner += dy;
      agree += Math.sign(at(x - 1, y, 3) - at(x + 1, y, 3)) * (at(x, y, 1) - 128); lean += Math.abs(at(x, y, 1) - 128);
    }
    seam /= 2 * N; inner /= 2 * N * (N - 1);
    ok(seam < inner * 1.8 + 1, `${f}: doesn't wrap (${seam.toFixed(1)} across its edge, ${inner.toFixed(1)} inside).`);
    ok(agree > 0 && lean / (N * N) > 1.5, `${f}: its lean is flat or goes the wrong way against its height.`);
    // the wallpaper test: an eighth of the layer is 35 cm, about a big stone; their tones must be near one another
    const cell = new Float64Array(E * E); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) cell[(y * E / N | 0) * E + (x * E / N | 0)] += at(x, y, 0) / ((N / E) ** 2) / 128;
    const sd = Math.sqrt(cell.reduce((s, v) => s + (v - 1) ** 2, 0) / cell.length);
    broad.push(`${f} ${sd.toFixed(3)}`);
    ok(sd < BROAD, `${f}: its broad pattern is ${sd.toFixed(3)}, over ${BROAD}: from a low flight it repeats like wallpaper.`);
  }
  // the floor finds ash by its layer's number, for its drifts (ashDrift)
  ok(new RegExp(`isAsh = vec4\\(equal\\(lay, vec4\\(${GROUND_LAYERS.indexOf('cinder')}\\.0\\)\\)\\)`).test(src) && GROUND_BLEND.ash[2] === 'cinder',
    'the floor looks for ash under another layer number than GROUND_LAYERS gives cinder: its drifts would lie on the wrong ground.');
  // the turns: whole numbers a tile (the window recentres by whole tiles), square, and undone for the light
  const tap = src.slice(src.indexOf('vec4 groundTap('), src.indexOf('// What the high places of each ground do'));
  const mats = [...tap.matchAll(/mat2\(([-\d., ]+)\)/g)].map((x) => x[1].split(',').map(Number)), back = [...tap.matchAll(/vec2\(([^()]+)\) \/ ([\d.]+)/g)];
  ok(mats.length === 2 && back.length === 2, 'groundTap no longer has its two turns where this gate reads them.');
  const coef = (expr, v) => { const t = expr.replace(/\s/g, '').match(new RegExp(`([-+]?[\\d.]*)\\*?[ab]\\.${v}`)); return !t ? 0 : t[1] === '' || t[1] === '+' ? 1 : t[1] === '-' ? -1 : +t[1]; };
  mats.forEach((M, i) => {
    ok(M.every(Number.isInteger), `turn ${i} is ${M}: not whole numbers, so the ground jumps when the window recentres.`);
    const len = Math.hypot(M[0], M[1]);
    ok(M[0] === M[3] && M[1] === -M[2], `turn ${i} is ${M}: it shears the layer.`);
    if (!back[i]) return;
    // the lean goes back by the transpose: world x = column 0 dotted with (g, b), world y = column 1
    const [ex, ey] = back[i][1].split(','), got = [coef(ex, 'g'), coef(ex, 'b'), coef(ey, 'g'), coef(ey, 'b')];
    ok(got.join() === M.join() && Math.abs(+back[i][2] - len) < 1e-3, `turn ${i} is ${M} and its light comes back by ${got} / ${back[i][2]}: stones would be lit from the wrong side.`);
  });
}

// ── 6. THE SNOW'S SPARKLE ─────────────────────────────────────────────────────
// Whole cells of a 19-a-tile grid were each brighter, for the raster's coarse rows: a pale square a metre wide on foot.
{
  const from = src.indexOf('// A dry sparkle'), snow = src.slice(from, src.indexOf('foam *= 1.0 - snowW', from));
  const m = /vec2\(gwx, gwy\) \* ([\d.]+)/.exec(snow), dot = /smoothstep\(([\d.]+), ([\d.]+) \+ fpx/.exec(snow);
  ok(from > 0 && m && dot, "the snow's sparkle isn't where this gate reads it, or it no longer keeps to the world when the window recentres.");
  if (m && dot) ok(+dot[2] / +m[1] * 18 < 0.03 && /length\(fract\(q\) - 0\.5\)/.test(snow), `a glint on the snow is ${(+dot[2] / +m[1] * 18 * 100).toFixed(1)} cm across its half, or a whole cell: squares on the lawn.`);
}

if (problems.length) {
  console.error('✗ groundblend:\n  - ' + problems.join('\n  - '));
  process.exit(1);
}
console.log(`✓ groundblend: ${keys.length} grounds; water and paving keep their edges, shares sum to 1, a tile keeps its middle, and the switch is written every frame. Textures' broad pattern: ${broad.join(', ')}.`);
