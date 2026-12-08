// gl:shader-size: no big shader program grows without someone deciding it should (docs/proposals/gl-core.md,
// phase 3 step 6; docs/proposals/glass-modern.md item 11).
//
//   node scripts/gl/shader-size.mjs              check against the baseline (runs in the push gate)
//   node scripts/gl/shader-size.mjs --list       print every program over the floor, change nothing
//   node scripts/gl/shader-size.mjs --update     rewrite the baseline after a shader shrank, or grew on purpose
//
// Why. Chrome's ANGLE compiles every shader through Direct3D, and a cold compile grows faster than its
// source: the park's lit program is about 35 s cold, the close-up figure's over a minute. KHR_parallel_
// shader_compile (gl/core/program.js) keeps that off the page, but not off the player's wait.
//
// What it measures: every program a renderer declares (declareProgram), loaded under the DOM stub, as the
// GPU gets it, every include already spliced in (the layers build their sources as strings), vertex plus
// fragment, in characters. A program is named by its file and its place among that file's declarations
// ('ballpark.js#1'). One at or over FLOOR characters needs a row in scripts/gl/shader-size-baseline.json and
// fails above it; a row may only go down. Under the floor isn't counted. No database, no port, and it writes
// nothing unless --update is passed.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import '../shapes/dom-stub.mjs';

const ROOT = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const BASELINE = join(ROOT, 'scripts', 'gl', 'shader-size-baseline.json');
const UPDATE = process.argv.includes('--update');
const LIST = process.argv.includes('--list');
const FLOOR = 20000;
// the renderers with programs big enough to matter; a new one goes here
const RENDERERS = ['context.js', 'ballpark.js', 'arena.js', 'room-renderer.js', 'figure-hd.js'];

globalThis.__glNameDeclares = true;
const GL = join(ROOT, 'client', 'game', 'js', 'panels', 'gl');
const core = await import('file:///' + join(GL, 'core', 'program.js').replace(/\\/g, '/'));
for (const f of RENDERERS) {
  try { await import('file:///' + join(GL, f).replace(/\\/g, '/')); } catch (err) {
    console.error(`gl:shader-size: ${f} wouldn't load under the DOM stub: ${err && err.message}`);
    process.exit(1);
  }
}

const sizes = {};
for (const p of core.declaredPrograms()) {
  // what the driver is sent: comments and indentation stripped (core/program.js compactGlsl)
  const n = core.compactGlsl(p.vs).length + core.compactGlsl(p.fs).length;
  if (n >= FLOOR && p.name) sizes[p.name] = n;
}
const sorted = Object.fromEntries(Object.entries(sizes).sort(([a], [b]) => a.localeCompare(b)));

if (LIST) {
  for (const [k, n] of Object.entries(sorted).sort((a, b) => b[1] - a[1])) console.log(String(n).padStart(8), k);
  process.exit(0);
}
if (UPDATE) {
  writeFileSync(BASELINE, JSON.stringify(sorted, null, 2) + '\n');
  console.log(`gl:shader-size baseline written: ${Object.keys(sorted).length} programs at or over ${FLOOR} characters.`);
  process.exit(0);
}

const base = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : {};
const fails = [];
let dropped = 0;
for (const [k, n] of Object.entries(sorted)) {
  if (!(k in base)) fails.push(`${k}: ${n} characters and no budget (a new program over ${FLOOR}, or a renamed one)`);
  else if (n > base[k]) fails.push(`${k}: ${n} characters, budget ${base[k]} (+${n - base[k]})`);
  else if (n < base[k]) dropped++;
}
if (fails.length) {
  console.error('gl:shader-size: a shader program grew past its budget. Make it smaller, or if it has to grow, run');
  console.error('node scripts/gl/shader-size.mjs --update and say why in the commit. A cold compile through Direct3D');
  console.error('grows faster than the source (gl/core/program.js).');
  for (const f of fails) console.error('  ' + f);
  process.exit(1);
}
if (dropped) console.log(`gl:shader-size: ${dropped} program(s) shrank below the baseline; run node scripts/gl/shader-size.mjs --update to lock it in.`);
