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

// What the compiler gets after the preprocessor: the lines inside an #if that the source's own numeric
// #defines switch off are dropped. One source built as several programs by flipping a #define (figure-hd.js's
// head, clothes and bare body) is measured as each program is compiled, not as the whole text each time.
// An #if this can't work out (a name it has no number for) keeps its lines, so it never under-counts.
export function preprocessed(src) {
  const defs = new Map(), out = [], stack = [];   // stack: { on, taken } per open #if; on = this branch is live
  const live = () => stack.every((f) => f.on);
  const evalIf = (expr) => {
    const js = expr.replace(/\bdefined\s*\(?\s*(\w+)\s*\)?/g, (m, n) => (defs.has(n) ? '1' : '0'))
      .replace(/[A-Za-z_]\w*/g, (n) => (defs.has(n) ? String(defs.get(n)) : '@'));
    if (js.includes('@') || /[^\d\s.()!=<>&|+\-*/]/.test(js)) return null;
    try { return !!Function('return (' + js + ')')(); } catch { return null; }
  };
  for (const line of src.split('\n')) {
    const t = line.trim(), m = t.match(/^#\s*(if|ifdef|ifndef|elif|else|endif|define)\b\s*(.*)$/);
    if (m && m[1] === 'define') {
      const d = m[2].match(/^(\w+)\s+(-?\d+(?:\.\d+)?)\s*$/);
      if (live() && d) defs.set(d[1], +d[2]);
      if (live()) out.push(line);
      continue;
    }
    if (!m) { if (live()) out.push(line); continue; }
    const [, kw, rest] = m;
    if (kw === 'if' || kw === 'ifdef' || kw === 'ifndef') {
      const v = kw === 'if' ? evalIf(rest) : kw === 'ifdef' ? defs.has(rest.trim()) : !defs.has(rest.trim());
      stack.push({ on: v !== false, taken: v === true, unknown: v === null });
    } else if (kw === 'elif') {
      const f = stack[stack.length - 1]; if (!f) continue;
      if (f.unknown) f.on = true;
      else { const v = f.taken ? false : evalIf(rest); f.on = v !== false; f.taken = f.taken || v === true; if (v === null) f.unknown = true; }
    } else if (kw === 'else') {
      const f = stack[stack.length - 1]; if (f) f.on = f.unknown || !f.taken;
    } else stack.pop();
    if (live()) out.push(line);
  }
  return out.join('\n');
}

// WHAT THE LOADING SCREEN WAITS FOR. It stays up till every one of the city's programs that isn't declared `late` has
// compiled (core/program.js warmScenes), so a big one the first picture can do without holds up every sign-in: the
// vehicles' and Mount Cinder's were 6.5 of the 7.5 s of compiling it waited for on a return visit (2026-12-27).
const WAITED = new Set(['context.js#1', 'floor.js#1', 'water.js#1', 'ground.js#1', 'solids.js#1', 'interiors.js#1', 'murmur-gpu.js#1',
  'ground-kit.js#1', 'fauna.js#2', 'fauna.js#3', 'fauna.js#4', 'decals.js#1']);
const waits = [];

const sizes = {};
for (const p of core.declaredPrograms()) {
  // what the driver is sent: comments and indentation stripped (core/program.js compactGlsl), after its #ifs
  const n = preprocessed(core.compactGlsl(p.vs)).length + preprocessed(core.compactGlsl(p.fs)).length;
  if (n >= FLOOR && p.name) sizes[p.name] = n;
  if (n >= FLOOR && p.scenes.includes('glass') && !p.late && !WAITED.has(p.name)) waits.push(p.name);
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
if (waits.length) {
  console.error('gl:shader-size: the loading screen would wait for ' + waits.join(', ') + '. Declare it { late: true } and poll it');
  console.error('(layerProgramAsync), or add it to WAITED here if the first picture is wrong without it.');
  process.exit(1);
}
if (dropped) console.log(`gl:shader-size: ${dropped} program(s) shrank below the baseline; run node scripts/gl/shader-size.mjs --update to lock it in.`);
