// gl:shader-inline: how many copies of a costly function Direct3D pastes into the shaders everybody waits for
// (docs/proposals/glass-120.md, "The browser stands still while a shader compiles").
//
//   node scripts/gl/shader-inline.mjs            check (runs in the push gate)
//   node scripts/gl/shader-inline.mjs --list     every function pasted in more than 8 times, change nothing
//
// Why. Direct3D has no calls: a function is copied in at every place it's called, and again for every copy of its
// caller, and compiling takes longer than the code grows. gl/solids.js read its noise at 26 places in a function called
// from nine, which was 14 s of compiling on a quiet machine and 35 to 47 s beside the rest of the city, with the browser
// stopped for whoever asked for it. shader-size.mjs counts characters, and can't see that. A call in a loop is one copy,
// so the way under a limit is usually a loop. Time a change with scripts/gl/compile-time.mjs.
import { join } from 'node:path';
import '../shapes/dom-stub.mjs';

const ROOT = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const url = (f) => 'file:///' + join(ROOT, 'client', 'game', 'js', 'panels', 'gl', f).replace(/\\/g, '/');
globalThis.__glNameDeclares = true;
const core = await import(url('core/program.js'));
for (const f of ['solids.js', 'interiors.js']) await import(url(f));

// copies of every function in main(), by its call sites and its callers' copies
export function copies(src) {
  const s = src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ''), body = new Map();
  for (const m of s.matchAll(/\b(?:void|float|int|bool|u?vec[234]|mat[234](?:x[234])?)\s+(\w+)\s*\([^();]*\)\s*\{/g)) {
    let i = m.index + m[0].length, d = 1;
    const from = i;
    for (; i < s.length && d; i++) { if (s[i] === '{') d++; else if (s[i] === '}') d--; }
    body.set(m[1], (body.get(m[1]) || '') + s.slice(from, i));
  }
  const calls = (b) => { const n = new Map(); for (const m of b.matchAll(/\b(\w+)\s*\(/g)) if (body.has(m[1])) n.set(m[1], (n.get(m[1]) || 0) + 1); return n; };
  const out = new Map();
  const walk = (f, k, deep) => { if (deep > 24) return; for (const [g, n] of calls(body.get(f))) { out.set(g, (out.get(g) || 0) + n * k); walk(g, n * k, deep + 1); } };
  walk('main', 1, 0);
  return out;
}

const progs = core.declaredPrograms(), frag = (n) => progs.find((p) => p.name === n)?.fs;
if (process.argv.includes('--list')) {
  for (const p of progs.filter((q) => /^(solids|interiors)/.test(q.name))) console.log(p.name, [...copies(p.fs)].filter(([, n]) => n > 8).sort((a, b) => b[1] - a[1]).map(([f, n]) => f + ' ' + n).join(', '));
  process.exit(0);
}
// [program, function, the most copies, why]. Lower one when it drops; raising one is a decision to make players wait.
const LIMITS = [
  // #1 is the world's, #2 the vehicles', #3 a seat's (the three programs, over FRAG in solids.js)
  ['solids.js#2', 'texHeight', 1, 'surfaceTex reads it in one loop'],
  ['solids.js#3', 'texHeight', 1, 'the same, for a seat'],
  ['solids.js#1', 'cuHeight', 1, 'the copper reads it in one loop'],
  ['interiors.js#1', 'shutterAt', 1, 'its scenes come with it'],
];
let bad = 0;
const fail = (m) => { bad++; console.error('  ✗ ' + m); };
for (const [p, f, most, why] of LIMITS) {
  const src = frag(p);
  if (!src) { fail(`${p}: no such program; is it declared under another name?`); continue; }
  const n = copies(src).get(f) || 0;
  if (n < 1) fail(`${p}: ${f} isn't called; take its row out of LIMITS`);
  else if (n > most) fail(`${p}: ${f} is pasted in ${n} times, limit ${most} (${why})`);
}
if (!/#define SHUT_PLAIN/.test(frag('interiors.js#1') || '')) fail('interiors.js: the rooms\' first program carries the shutters\' scenes (SHUT_PLAIN), 24 of 28 s of compiling');
if (bad) process.exit(1);
console.log(`gl:shader-inline: ${LIMITS.length} limits hold`);
