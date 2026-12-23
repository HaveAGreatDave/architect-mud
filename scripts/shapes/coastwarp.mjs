// THE COAST WARP, CHECKED — two claims that are silent when wrong, and one of them shipped wrong.
//
// `RENDER_TUNE.coastWarp` domain-warps the ground sampling position so a coast meanders off the
// square tile grid instead of poking out as hard 90° corners. It does that by displacing the point
// the LUT is read at, which is a map of the plane onto itself — and a map of the plane onto itself
// has to be INJECTIVE or it is not a warp, it is a fold.
//
// ⚠ IT FOLDED. It was one sine per axis at amplitude 0.9 tiles and frequency 1.9 rad/tile, and
// the Jacobian determinant of that pair bottoms out at -2.13: at every antinode the map turns the
// plane inside out over a lens about a tile across. What a fold draws is a CUSP, so the warp was
// putting a row of sharp corners on the coast at the sine's own 3.3-tile period — sharper corners,
// at a higher frequency, than the tile quantisation it exists to soften. It read as a sawtooth on
// every shoreline in the game, and south of Coldwater the river came out as a zigzag with the pond
// on the end of it rendered as a starburst.
//
// That is invisible to every other gate in this repo. It is not a crash, not a NaN, not a dropped
// uniform, not a geometry mismatch — it is a correct shader drawing a wrong shape, and the only
// thing that can say so is the arithmetic. So:
//
//   1. THE WARP NEVER FOLDS at the shipping amplitude, at any phase.
//   2. THERE IS ONE COPY. gl/coast-glsl.js states the warp and every layer that asks where the water
//      is includes it: the floor, the sea mesh, its foam and its curling lip. Until 2026-12-22 only
//      the floor bent, so the land and the sea had two coasts up to a tile apart.
//   3. THE SEA'S JACOBIAN IS THE WARP'S. coastField writes the derivative out by hand to turn the
//      shore normal back to the world; a slip there breaks waves at an angle to the beach.
//
// ⚠ THE COEFFICIENTS ARE READ OUT OF THE SOURCE, NOT RESTATED HERE.
import { readFileSync } from 'node:fs';
import { blank } from '../lib/blank-scanner.mjs';

const GL = 'client/game/js/panels/gl/coast-glsl.js';
const LAYERS = ['floor', 'water', 'sea-foam', 'sea-lip'].map((n) => `client/game/js/panels/gl/${n}.js`);
const RASTER = 'client/game/js/panels/windshield.js';

// One octave of the warp: weight, the frequency on the CROSS axis, and on the point's OWN axis.
const OCTAVE = /([\d.]+)\s*\*\s*sin\(\s*aw\.([xy])\s*\*\s*([\d.]+)\s*[-+]\s*aw\.([xy])\s*\*\s*([\d.]+)/g;

// ⚠ THE SHADER CANNOT GO THROUGH `blank()`, which blanks template literals. GLSL only has the two
// comment forms, so strip those and nothing else.
const stripGlslComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, '');
const coastSrc = stripGlslComments(readFileSync(GL, 'utf8').replace(/\r\n/g, '\n'));

// The two axes of coastShift: [x's octaves, y's octaves].
function axes() {
  const body = /vec2 coastShift\(vec2 aw\) \{([\s\S]*?)\n\}/.exec(coastSrc);
  if (!body) throw new Error(`coastwarp: no coastShift in ${GL}`);
  const all = [...body[1].matchAll(OCTAVE)].map((m) => ({ w: +m[1], ax: m[2], fa: +m[3], fb: +m[5] }));
  const out = [all.filter((o) => o.ax === 'y'), all.filter((o) => o.ax === 'x')];
  if (!out[0].length || out[0].length !== out[1].length) throw new Error(`coastwarp: could not read the octaves out of ${GL}`);
  return out;
}

// The shipping amplitude, off the tunable rather than off a number written here.
function shippingAmp() {
  const src = blank(readFileSync(RASTER, 'utf8'));
  const m = /coastWarp:\s*([\d.]+)/.exec(src);
  if (!m) throw new Error('coastwarp: no RENDER_TUNE.coastWarp in windshield.js');
  return +m[1];
}

// Min determinant of ∂(nx,ny)/∂(x,y) over a patch wide enough to visit every phase of every
// octave. Positive everywhere ⇒ the warp is a warp; anywhere ≤ 0 ⇒ it folds the plane there.
function minJacobian(amp, oct, step = 0.04, span = 40) {
  let worst = Infinity, at = null;
  for (let x = 0; x < span; x += step) {
    for (let y = 0; y < span; y += step) {
      let dnxdx = 1, dnxdy = 0, dnydx = 0, dnydy = 1;
      for (const { w, fa, fb } of oct) {
        const c1 = Math.cos(y * fa + x * fb);          // nx displaced by sin(awy·fa + awx·fb)
        const c2 = Math.cos(x * fa - y * fb + 2.1);    // ny is the same wave with the axes swapped
        dnxdx += amp * w * fb * c1; dnxdy += amp * w * fa * c1;
        dnydx += amp * w * fa * c2; dnydy += -amp * w * fb * c2;
      }
      const det = dnxdx * dnydy - dnxdy * dnydx;
      if (det < worst) { worst = det; at = [x.toFixed(2), y.toFixed(2)]; }
    }
  }
  return { worst, at };
}

const report = process.argv.includes('--report');
const amp = shippingAmp();
const [gl, glY] = axes();
const fails = [];

// 1 — one expression: both axes the same waves, no layer with a copy, every layer including it.
const key = (o) => o.map(({ w, fa, fb }) => `${w}·sin(${fa},${fb})`).join(' + ');
if (key(gl) !== key(glY)) fails.push(`  the two axes of coastShift are different waves:\n      ${key(gl)}\n      ${key(glY)}`);
for (const path of LAYERS) {
  const src = stripGlslComments(readFileSync(path, 'utf8'));
  if (/sin\([^)]*\* 0\.55 [-+]/.test(src)) fails.push(`  ${path} holds its own copy of the coast warp; include gl/coast-glsl.js`);
  if (!/\$\{COAST_(SEA_)?GLSL\}/.test(src)) fails.push(`  ${path} does not include the shared coast, so its waterline is a different one`);
  if (!path.endsWith('floor.js') && !/coastField\(w, coastJ\)/.test(src)) fails.push(`  ${path} reads the shelf off the straight tile grid, not the coast the floor painted`);
}

// 3 — coastField's Jacobian: its cosines are the same octaves, each differentiated by its own frequencies.
{
  const cos = [...coastSrc.matchAll(/([\d.]+)\s*\*\s*cos\(\s*a\.([xy])\s*\*\s*([\d.]+)\s*[-+]\s*a\.([xy])\s*\*\s*([\d.]+)/g)].map((m) => ({ w: +m[1], ax: m[2], fa: +m[3], fb: +m[5] }));
  if (key(cos.filter((o) => o.ax === 'y')) !== key(gl) || key(cos.filter((o) => o.ax === 'x')) !== key(glY)) fails.push('  coastField differentiates different waves from the ones coastShift bends by');
  const J = (/J = mat2\(([\s\S]*?)\);\n/.exec(coastSrc.slice(coastSrc.indexOf('float c1'))) || [])[1] || '';
  const want = [[1, 'fb', 2, 'fb'], [3, 'fa', 4, 'fa'], [1, 'fa', 2, 'fa'], [3, 'fb', 4, 'fb']]
    .map(([a, f, b, g]) => `c${a} * ${gl[0][f]} + c${b} * ${gl[1][g]}`);
  let at = 0;
  for (const t of want) { at = J.indexOf(t, at); if (at < 0) { fails.push(`  coastField's Jacobian has no '${t}' where the warp's derivative puts it`); break; } }
}

// 2 — it does not fold.
const { worst, at } = minJacobian(amp, gl);
if (worst <= 0) {
  fails.push(`  the warp FOLDS at amplitude ${amp}: min Jacobian determinant ${worst.toFixed(3)} at `
    + `(${at[0]}, ${at[1]}). A folded domain warp draws cusps, not a meander — it puts sharper `
    + 'corners on the coast than the tile grid it exists to soften. Keep amplitude × frequency '
    + 'under 1 per octave: carry the throw on a slow octave and the raggedness on a fast one.');
}

if (report) {
  const tot = gl.reduce((s, o) => s + o.w * amp, 0);
  console.log(`coast warp — amplitude ${amp} tiles over ${gl.length} octave(s):`);
  for (const { w, fa, fb } of gl) {
    console.log(`  w ${w.toFixed(2)}  freq ${fa} rad/tile (${(2 * Math.PI / fa).toFixed(1)}-tile `
      + `wavelength)  cross ${fb}  →  amp×freq ${(amp * w * fa).toFixed(3)}`);
  }
  console.log(`  peak displacement ${tot.toFixed(2)} tiles, min Jacobian determinant ${worst.toFixed(3)}`);
}

if (fails.length) {
  console.error(`✗ coastwarp — ${fails.length} problem(s):`);
  for (const f of fails) console.error(f);
  process.exit(1);
}
console.log(`✓ coastwarp: ${gl.length} octave(s) at amplitude ${amp}, one copy in every layer, `
  + `min Jacobian determinant ${worst.toFixed(3)} (> 0, so it never folds)`);
