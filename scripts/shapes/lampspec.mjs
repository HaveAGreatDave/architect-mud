// lampspec: lamps and signs as highlights (gl/core/glsl/lampspec.js) and neon tubes as lights (gl/tube-light.js).
//
//   node scripts/shapes/lampspec.mjs
//
// Two promises. A highlight is never a wash: brick and render get next to nothing, which is what let it in where the
// wall wash was cut six times. And a tube lights people, cars and its own two metres of wall, and never the road or
// the rain, which were tuned without it.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { t2m } from '../../client/shared/world-scale.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url)), P = 'client/game/js/panels/';
const read = (f) => readFileSync(ROOT + P + f, 'utf8').replace(/\r\n/g, '\n');
let n = 0, bad = 0;
const check = (what, ok, why = '') => { n++; if (!ok) { bad++; console.log(`  ✗ ${what}${why ? ` (${why})` : ''}`); } };
const { lampSpec, LAMP_SPEC_GLSL } = await import('../../client/game/js/panels/gl/core/glsl/lampspec.js');
const { tubeCands, tubeLights, TUBE_LIGHT: T } = await import('../../client/game/js/panels/gl/tube-light.js');

// ── the highlight
const norm = (v) => { const q = Math.hypot(...v); return v.map((x) => x / q); };
const N = [0, 0, 1], L = norm([0.5, 0, 1]), M = norm([-0.5, 0, 1]);   // M is L's mirror image: the highlight's middle
const smooth = 0.12, brick = Math.sqrt(2 / 10);
check('polished metal shows a lamp', lampSpec(L, 1, N, M, smooth, 0.7) > 0.3, String(lampSpec(L, 1, N, M, smooth, 0.7)));
check('brick gets next to nothing', lampSpec(L, 1, N, M, brick, 0.04) < 0.02, String(lampSpec(L, 1, N, M, brick, 0.04)));
check('it is where the reflection is, not all over', lampSpec(L, 1, N, L, smooth, 0.7) < 0.1 * lampSpec(L, 1, N, M, smooth, 0.7));
check('a lamp behind the wall lights nothing', lampSpec([0, 0, -1], 1, N, M, smooth, 0.7) === 0);
let top = 0;
for (let a = 0.05; a <= 1; a += 0.05) for (let d = 0.01; d < 4; d *= 1.6) for (let t = -1.5; t <= 1.5; t += 0.1) top = Math.max(top, lampSpec(L, d, N, norm([Math.sin(t), 0, Math.cos(t)]), a, 0.9));
check('it never passes 1, however near or smooth', top <= 1, String(top));
check('the shader reads the same numbers', /0\.04 \/ \(2\.0 \* dist \+ 0\.04\)/.test(LAMP_SPEC_GLSL) && /0\.02 \/ w2/.test(LAMP_SPEC_GLSL));

// ── the tubes. The camera stands at the origin looking along +x (sinh 1, cosh 0).
const cam = (o = {}) => ({ sinh: 1, cosh: 0, back: 0, fx: 0, fy: 0, ox: 0, oy: 0, ...o });
const tube = (x, y, rgb = [90, 255, 120], o = {}) => ({ a: [x, y - 0.1, 0.2], b: [x, y + 0.1, 0.2], rgb, alpha: 1, glow: 6, w: 2, ...o });
const count = (list, c = cam()) => tubeCands(list, c).n;
check('a neon tube is a light', count([tube(1, 0)]) > 0);
check('a white wire, a dull one, one with no glow and the rainbow are not', count([tube(1, 0, [255, 250, 240]), tube(1, 0, [20, 90, 30]), tube(1, 0, undefined, { glow: 0 }), tube(1, 0, undefined, { add: 1 })]) === 0);
check('nor is one out of reach', count([tube(T.far + 2, 0)]) === 0);
check('a sign of two hundred strokes is a handful of lights', count(Array.from({ length: 200 }, (_, i) => tube(1, i / 1000))) <= 4);
const lights = tubeLights(tubeCands([tube(1, 0)], cam()), cam(), 1, {});
check('it carries colour for people, cars and walls', lights.length > 0 && lights.every((l) => l.lamp[1] > l.lamp[0] && l.lamp[1] > 0.05));
check('and nothing for the road and the rain, which read rgbRaw and rgb', lights.every((l) => l.rgbRaw.every((v) => v === 0) && l.rgb.every((v) => v === 0)));
check('by day it is off', tubeLights(tubeCands([tube(1, 0)], cam()), cam(), 0, {}).length === 0);
check('a street of tubes stays under the cap', tubeLights(tubeCands(Array.from({ length: 4000 }, (_, i) => tube((i % 80) / 8 - 5, Math.floor(i / 80) / 5 - 5)), cam()), cam(), 1, {}).length <= T.max);
check('and its wall reach is about two metres, inside its whole reach', t2m(T.near) < 3 && T.near < T.reach);

// a sign you've turned from still lights whoever you're talking to
const mem = new Map(), sign = [tube(1, 0)], back = cam({ sinh: -1 });
tubeCands(sign, cam(), null, mem, { x: 900, y: 900 });
const kept = tubeCands([], back, null, mem, { x: 900, y: 900 });
check('a tube behind you is remembered', kept.n > 0 && Math.abs(kept.d[0] - 1) < 0.01);
const moved = tubeCands([], cam({ sinh: -1 }), null, mem, { x: 901, y: 900 });
check('in the same place in the world when the map window moves', moved.n === kept.n && Math.abs(moved.d[0]) < 0.01, String(moved.d[0]));
check('forgotten when you look back and it has gone', tubeCands([], cam(), null, mem, { x: 900, y: 900 }).n === 0);
tubeCands(sign, cam(), null, mem, { x: 900, y: 900 });
check('and when you walk off', tubeCands([], back, null, mem, { x: 910, y: 900 }).n === 0 && mem.size === 0);
let c = null; const m2 = new Map();
for (let i = 0; i < 50; i++) c = tubeCands(sign, cam({ fx: i / 500 }), c, m2, { x: 900, y: 900 });
check('one you keep looking at is not counted twice', c.n === tubeCands(sign, cam()).n, String(c.n));

// ── how it's wired
const WS = read('windshield.js'), W = read('gl/world.js'), C = read('gl/context.js');
check('the switch is sent, and off on a phone', /glShine: opts\.glShine/.test(read('gl/install.js')) && /glShine: 0,/.test(WS));
check('night only', /opts\.glShine > 0 && opts\.night > 0\.01/.test(W));
check('the road keeps the list it was tuned on, without the tubes', /const wallGrid = tubes/.test(W) && /setLightGrid\(wallGrid\)/.test(W) && /^    gridLights,$/m.test(W));
check('brick, stone, render and board take no highlight at all', /shOn = uShine \* solid \* smoothstep\(16\.0, 24\.0, shM\.x\)/.test(C) && /if \(shOn > 0\.0\) \{\n\s+float hd/.test(C));
check('a sign on its own wall is brought under the cap whole, or it turns grey', /sg \* cap \/ \(cap \+ max\(sg\.r/.test(C));

console.log(bad ? `✗ lampspec: ${bad} of ${n} failed` : `✓ lampspec: ${n} checks: a highlight is never a wash, and a tube lights people, cars and its own wall but not the road`);
process.exit(bad ? 1 : 0);
