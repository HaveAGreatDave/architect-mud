// eye-adapt: the eye catching up with a change of light (client/game/js/panels/gl/hdr.js EYE_TUNE,
// docs/proposals/eye-adaptation.md).
//
//   node scripts/shapes/eye-adapt.mjs
//
// The one promise it makes is that a settled picture is never changed, since every palette and room was graded by eye at a
// fixed exposure. So this takes the grade's own line out of the shader and runs it: 1 exactly when the eye is used to what
// it sees, inside its ends whatever happens, and up when the light goes up.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import './dom-stub.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url)), P = 'client/game/js/panels/';
const read = (f) => readFileSync(ROOT + f, 'utf8').replace(/\r\n/g, '\n');
let n = 0, bad = 0;
const check = (what, ok, why = '') => { n++; if (!ok) { bad++; console.log(`  ✗ ${what}${why ? ` (${why})` : ''}`); } };
const { EYE_TUNE: E } = await import('../../client/game/js/panels/gl/hdr.js');
const H = read(P + 'gl/hdr.js'), WS = read(P + 'windshield.js');

// ── the grade's own line
const line = /float off = e\.x - e\.y;\s*seen \*= ([^;]+);/.exec(H);
check('the grade scales the exposure by the gap between what is seen and what the eye is used to', !!line);
if (line) {
  const seen = new Function('off', 'uEyeK', 'const { exp, sign, max, abs } = Math, clamp = (v, a, b) => Math.max(a, Math.min(b, v)); return ' + line[1]);
  const at = (off) => seen(off, { x: E.k, y: E.slack, z: E.lo, w: E.hi });
  check('a settled picture is not changed, to the bit', at(0) === 1 && at(E.slack * 0.99) === 1 && at(-E.slack * 0.99) === 1);
  const all = Array.from({ length: 101 }, (_, i) => at((i - 50) / 8));
  check('it never leaves its ends', all.every((v) => v >= E.lo && v <= E.hi), `${Math.min(...all)} to ${Math.max(...all)}`);
  check('brighter is brighter and darker is darker, with no step backwards', at(1) > 1 && at(-1) < 1 && all.every((v, i) => !i || v >= all[i - 1]));
}
check('its ends are either side of 1', E.lo > 0.4 && E.lo < 1 && E.hi > 1 && E.hi < 2);
check('it gets used to a change in a few seconds, and the meter runs ahead of it', E.up > 0.5 && E.down > 0.5 && E.quick > 2 * Math.max(E.up, E.down));
check('a held-up frame is not a fresh start (a doorway can hold one 1.5 s)', E.gap >= 3);

// ── how it's wired
check('the switch reaches the grade', /glEyeAdapt: v\.eyeLive \? RENDER_TUNE\.glEyeAdapt : 0/.test(WS) && /glEyeAdapt: opts\.glEyeAdapt/.test(read(P + 'gl/install.js')) && /eye: opts\.glEyeAdapt > 0/.test(read(P + 'gl/world.js')) && /opts\.eye && EYE_TUNE\.k > 0 \? meter/.test(H));
check('only the live view asks for it, never a harness', /eyeLive: true/.test(read(P + 'freelook-view.js')));
check('off on a phone', /glEyeAdapt: 0,/.test(WS));
check('and nothing is read back from the GPU', !/readPixels/.test((/function meter\([\s\S]*?\n  \}\n/.exec(H) || ['readPixels'])[0]));

console.log(bad ? `${bad} of ${n} failed` : `✓ eye-adapt: ${n} checks. A settled picture is the picture it always was.`);
process.exit(bad ? 1 : 0);
