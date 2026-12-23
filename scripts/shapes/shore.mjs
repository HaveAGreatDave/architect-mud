// THE SHORE'S CLOCK AND ITS TWO TWINS (gl/shore-glsl.js, gl/coast-glsl.js, gl/shore-kit.js;
// docs/reference/glass-notes.md "The shore").
//
// The foam on the water, the wash on the sand and the spray on the rocks are one wave because all
// three read one clock, and boulders and reeds stand at the water's edge because the CPU bends the
// coast as the shader does. Two of those are written twice, in GLSL and in JS. So:
//
//   1. shorePhaseAt IS shorePhase, and coastPointJS IS coastPoint. The GLSL is run here as JS.
//   2. THE CLOCK WRAPS WITH THE SEA'S: a whole number of waves in one seaClock lap, and it's SHORE_WRAP.
//   3. THE PACKING HOLDS: every distance the depth plane stores fits in its byte.
//   4. THE KIT IS THE SAME EVERY TIME, and stands where the shore is: nothing on an inland tile.
import { readFileSync } from 'node:fs';
import { SHORE_GLSL, SHORE_W, SHORE_WRAP, SHORE_D0, SHORE_DQ, shorePhaseAt } from '../../client/game/js/panels/gl/shore-glsl.js';
import { coastPointJS } from '../../client/game/js/panels/gl/coast-glsl.js';
import { kitTile } from '../../client/game/js/panels/gl/shore-kit.js';

const fails = [], ok = (c, m) => { if (!c) fails.push(m); };
const M = 'const {sin,cos,sqrt,max,min,floor,abs}=Math;';

// 1a. The clock.
{
  const body = /float shorePhase\(vec2 aw, float t\) \{\s*return ([\s\S]*?);\s*\}/.exec(SHORE_GLSL);
  ok(body, 'no shorePhase in SHORE_GLSL');
  if (body) {
    const f = new Function('aw', 't', `${M} const SHORE_TAU=6.2831853; return ${body[1]};`);
    let worst = 0;
    for (let i = 0; i < 400; i++) { const x = 850 + i * 0.37, y = 940 - i * 0.29, t = i * 1.57; worst = Math.max(worst, Math.abs(f({ x, y }, t) - shorePhaseAt(x, y, t))); }
    ok(worst < 1e-6, `shorePhaseAt is ${worst.toFixed(4)} waves off shorePhase: the spray goes up before or after the foam gets there`);
  }
}
// 1b. The bend.
{
  const src = readFileSync('client/game/js/panels/gl/coast-glsl.js', 'utf8').replace(/\/\/[^\n]*/g, '');
  const body = /vec2 coastShift\(vec2 aw\) \{\s*return vec2\(([\s\S]*?)\);\s*\}/.exec(src);
  ok(body, 'could not read coastShift');
  if (body) {
    const f = new Function('aw', `${M} return [${body[1]}];`);
    let worst = 0;
    for (let i = 0; i < 400; i++) {
      const x = i * 0.11 - 20, y = 17 - i * 0.07, s = f({ x: x + 876, y: y + 900 }), p = coastPointJS(x, y, 876, 900, 0.9, () => false);
      worst = Math.max(worst, Math.hypot(p[0] - x - 0.9 * s[0], p[1] - y - 0.9 * s[1]));
    }
    ok(worst < 1e-6, `coastPointJS is ${worst.toFixed(4)} tiles off the shader's coast: boulders and reeds stand away from the water`);
    const q = coastPointJS(3.2, 4.1, 876, 900, 0.9, () => true);
    ok(q[0] === 3.2 && q[1] === 4.1, 'coastPointJS bends paving, and a quay is square');
  }
}
// 2. The wrap.
const lap = SHORE_W * 628.3185307 / (2 * Math.PI);
ok(Math.abs(lap - SHORE_WRAP) < 1e-6, `a seaClock lap is ${lap.toFixed(3)} waves, not ${SHORE_WRAP}: the wash jumps when the clock wraps`);
// 3. The packing.
ok((3 + SHORE_D0) * SHORE_DQ <= 255, 'three tiles out does not fit in the depth plane\'s blue byte');
ok(SHORE_D0 * SHORE_DQ >= 1, 'nothing is left of the byte for the land side of the waterline');
// 4. The kit: land for y < 0, sea from there on; mud, then rock, then paving.
const world = (kind, paved) => ({
  water: (x, y) => (y >= 0 ? 1 : 0), paved: (x, y) => paved && y < 0, plain: (x, y) => paved && y < 0,
  open: (x, y) => y >= 0, col: () => [0.5, 0.4, 0.3], shore: () => [paved ? 1 : 0, kind],
});
const flat = (o) => JSON.stringify(o);
const all = (g) => { const n = { box: 0, bollard: 0, rock: 0, reed: 0 }; for (let y = -2; y <= 1; y++) for (let x = -4; x <= 4; x++) { const t = kitTile(g, x, y, 881, 915, 0.9); for (const k in n) n[k] += t[k].length / 12; } return n; };
const mud = all(world(0, false)), rock = all(world(1, false)), quay = all(world(0.5, true));
ok(mud.reed > 0 && !mud.rock && !mud.box, `a marsh should be reeds and nothing else: ${flat(mud)}`);
ok(rock.rock > 0 && !rock.reed && !rock.box, `a rock shore should be boulders and nothing else: ${flat(rock)}`);
ok(quay.box > 0 && quay.bollard > 0 && !quay.reed, `a quay should be coping and bollards: ${flat(quay)}`);
ok(flat(kitTile(world(1, false), 0, 0, 881, 915, 0.9)) === flat(kitTile(world(1, false), 0, 0, 881, 915, 0.9)), 'the same tile came out two ways');
ok(flat(kitTile(world(1, false), 0, -8, 881, 915, 0.9)) === flat({ box: [], bollard: [], rock: [], reed: [], spray: [] }), 'boulders on an inland tile');
for (const [n, g] of [['mud', mud], ['rock', rock]]) ok(g.reed + g.rock < 9 * 4 * 260, `${n}: too much of it`);

if (fails.length) { console.error(`✗ shore — ${fails.length} problem(s):`); for (const f of fails) console.error('  ' + f); process.exit(1); }
console.log(`✓ shore: one clock (${SHORE_WRAP} waves a lap), one coast, and ${mud.reed} reeds, ${rock.rock} boulders, ${quay.box} stones and timbers over the test shore`);
