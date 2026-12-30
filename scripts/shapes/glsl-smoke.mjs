// glsl-smoke — the shaders have no compiler on this side of the browser, so give them one rule.
//
//   node scripts/shapes/glsl-smoke.mjs
//
// ⚠ THIS EXISTS BECAUSE A SHADER THAT DOES NOT COMPILE LOOKS LIKE A SHADER THAT DRAWS BADLY.
// `createGLView` catches the throw, sets `RENDER_TUNE.gl` back to 0 and finishes the frame in 2-D —
// which is exactly right for a machine with no WebGL2 and exactly wrong as a way to find out you
// mistyped a uniform. The floor shader lost its two depth uniforms in an edit and came back as a
// green wash over ten test scenes; every one of them measured as a fidelity regression, and none of
// them said "did not compile".
//
// There is no build step here and no headless GL, so nothing between an editor and a player's GPU
// ever reads this code — the same gap `client:smoke` fills for JavaScript, one layer down. Two
// checks, both purely textual, both aimed at the one failure that is silent:
//
//   1. every uXxx / aXxx identifier a shader USES is DECLARED in that same shader
//   2. every name the JS asks for by string — getUniformLocation(prog, 'uXxx') — is declared in one
//      of that file's shaders
//
// The second is the quieter half: a missing uniform location is `null`, `gl.uniform1f(null, x)` is
// a legal no-op, and the shader simply reads zero for ever.
//
// ⚠ COMMENTS ARE STRIPPED FIRST. Shader comments name their own uniforms constantly ("the LUT is
// uMh x uMh"), and a first cut without the strip reported every one of them.
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(process.argv[2] || 'client/game/js/panels/gl');
const files = fs.readdirSync(ROOT).filter((f) => f.endsWith('.js')).sort();

// GLSL comments only — the JS around the literal keeps its own.
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');

// ── ⚠ AND A RESERVED WORD AS A NAME ────────────────────────────────────────────────────────
// `float al = 0.0, out = 1.0;` reads like any other declarator, and GLSL refuses it: `out` is a
// storage qualifier. The confetti's flake shader shipped that way in spectacle.js, the park's whole
// program failed to link, and the Grandstand fell back to the 2-D Gameday on every machine. GLSL ES
// 3.00's keywords and the words it reserves for later, the ones a variable might plausibly be called.
const RESERVED = new Set(['in', 'out', 'inout', 'uniform', 'const', 'layout', 'centroid', 'flat', 'smooth', 'attribute', 'varying', 'precision',
  'highp', 'mediump', 'lowp', 'invariant', 'discard', 'return', 'break', 'continue', 'do', 'for', 'while', 'switch', 'case', 'default', 'if', 'else',
  'true', 'false', 'struct', 'void', 'common', 'partition', 'active', 'asm', 'class', 'union', 'enum', 'typedef', 'template', 'this', 'resource',
  'goto', 'inline', 'noinline', 'volatile', 'public', 'static', 'extern', 'external', 'interface', 'long', 'short', 'double', 'half', 'fixed',
  'unsigned', 'superp', 'input', 'output', 'filter', 'sizeof', 'cast', 'namespace', 'using', 'sample', 'patch', 'subroutine', 'buffer', 'shared']);
// The plain template-literal consts a file can splice into a shader, its own and the ones it imports, each with its own
// splices already expanded. ⚠ TO ANY DEPTH, EACH IN ITS OWN FILE'S SCOPE: gl/envcube.js splices sky.js's SKY_DIR_GLSL,
// which splices night-sky.js's NIGHT_SKY_GLSL. One level deep, that reported uNightK as undeclared in a good shader.
const SNIPPET = /\bconst\s+([A-Za-z_]\w*)\s*=\s*`([^`]*)`/g;
// A snippet made from another by swapping lines of it: `const A = B.replace('x', 'y').replace('z', 'w');`. interiors.js
// takes the room light that way, with its lamps' share left to the bake, and cut out unread it hid every uniform the
// light declares. A swap that finds nothing is a problem of its own: the shader still compiles, and the change isn't in it.
const STR = "'((?:[^'\\\\\\n]|\\\\.)*)'";
const SWAP = new RegExp(`\\.replace\\(\\s*${STR}\\s*,\\s*${STR}\\s*\\)`, 'g');
const DERIVED = new RegExp(`\\bconst\\s+([A-Za-z_]\\w*)\\s*=\\s*([A-Za-z_]\\w*)((?:\\s*\\.replace\\(\\s*${STR}\\s*,\\s*${STR}\\s*\\))+)\\s*;`, 'g');
const unquote = (t) => t.replace(/\\(.)/g, (all, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : c));
const lostSwaps = new Set();
const IMPORT = /\bimport\s*\{([^}]*)\}\s*from\s*['"](\.{1,2}\/[^'"]+)['"]/g;
const expandWith = (map, s) => s.replace(/\$\{\s*([A-Za-z_]\w*)\s*\}/g, (all, n) => (map.has(n) ? map.get(n) : all));
const snippetCache = new Map();
function snippetsOf(file) {
  if (snippetCache.has(file)) return snippetCache.get(file);
  const map = new Map();
  snippetCache.set(file, map);   // set first, so an import cycle ends here
  const src = fs.readFileSync(file, 'utf8');
  for (const im of src.matchAll(IMPORT)) {
    const p = path.join(path.dirname(file), im[2]);
    if (!fs.existsSync(p)) continue;
    const dep = snippetsOf(p);
    for (const part of im[1].split(',')) {
      const [from, to] = part.trim().split(/\s+as\s+/);
      if (from && dep.has(from)) map.set(to || from, dep.get(from));
    }
  }
  // In file order, so a snippet spliced into a later one is already whole.
  const own = [...[...src.matchAll(SNIPPET)].map((m) => ({ at: m.index, m })), ...[...src.matchAll(DERIVED)].map((m) => ({ at: m.index, m, from: true }))].sort((a, b) => a.at - b.at);
  for (const { m: s, from } of own) {
    if (!from) { if (!/^#version/.test(s[2])) map.set(s[1], expandWith(map, s[2])); continue; }
    if (!map.has(s[2])) continue;   // (made from a whole shader, which isn't a snippet and is read where it's written)
    let text = map.get(s[2]);
    for (const w of s[3].matchAll(SWAP)) {
      const was = unquote(w[1]);
      if (!text.includes(was)) lostSwaps.add(`${path.basename(file)}: ${s[1]} replaces '${was}', which isn't in ${s[2]}, so it changes nothing`);
      text = text.replace(was, () => unquote(w[2]));
    }
    map.set(s[1], text);
  }
  return map;
}
const problems = [];
let shaders = 0, names = 0, asks = 0;

for (const f of files) {
  const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  // A shader is a template literal opening with the version pragma. Nothing else in these files
  // starts that way, and the house style forbids a backtick inside a template literal, so the
  // first backtick after the pragma is the end of the source.
  const bodies = [];
  const declaredInFile = new Set();
  // ⚠ A NAME THE JS SUBSTITUTES OUT IS NOT AN IDENTIFIER THE COMPILER EVER SEES. Three shaders
  // size an array from a JS constant the only way GLSL ES allows — `src.split('SSAO_TAPS')
  // .join(String(SSAO_TAPS))` — so the token is gone before `shaderSource` is called. Read off
  // the substitution itself rather than from a list, or the list is a second copy of it.
  const substituted = [...src.matchAll(/\.split\(\s*['"]([A-Z_][A-Z0-9_]*)['"]\s*\)/g)].map((m0) => m0[1]);
  // ⚠ A SNIPPET THE SAME FILE SPLICES IN IS PART OF THE SHADER. seabed.js declares its lamp
  // uniforms once in `const LAMP = \`...\`` and splices `${LAMP}` into three shaders; cutting the
  // interpolation (below) hid those declarations and reported every use of them. So a `${NAME}`
  // naming a plain template-literal const in this file is expanded first. Anything else (an
  // imported snippet, an expression) is still cut, as before.
  const snippets = snippetsOf(path.join(ROOT, f));
  // ⚠ A DECLARATION THE JS WRITES BY MAPPING A TABLE IS STILL A DECLARATION. gl/crowd.js turns
  // FAN_CLIPS into `const vec4 C_${c.name.toUpperCase()} = ...;` lines, one per clip, so C_SIT is
  // a real GLSL const the compiler sees, but its name only exists after the map runs. Read the
  // prefix off the generator (`const <type> C_${`) and accept any caps name that starts with it.
  const genPrefixes = new Set();
  const readGen = (text) => {
    for (const g of text.matchAll(/\bconst\s+(?:float|int|uint|bool|[iub]?vec[234]|mat[234])\s+([A-Z][A-Z0-9]*_)\$\{/g)) genPrefixes.add(g[1]);
  };
  readGen(src);
  // A sibling module's generated consts count too (its snippets came with snippetsOf above).
  for (const im of src.matchAll(IMPORT)) {
    const p = path.join(path.dirname(path.join(ROOT, f)), im[2]);
    if (!fs.existsSync(p)) continue;
    readGen(fs.readFileSync(p, 'utf8'));
  }
  const expand = (s) => expandWith(snippets, s);
  const re = /`#version 300 es([\s\S]*?)`/g;
  let m;
  while ((m = re.exec(src))) {
    const body = stripComments(expand(m[1]));
    bodies.push(body);
    shaders++;
    const declared = new Set();
    // ⚠ EVERY DECLARATOR: `uniform vec4 uKitCell, uKitPants, uKitSock;` is three uniforms, and a
    // regex that stops at the first reported the other two in figure-hd.js. No parens in the
    // list, so a function's `in vec2 p)` parameter is never read as one.
    // An array sized from the JS (`uBone[${NB}]`) keeps its braces, so a bracket may hold anything.
    for (const d of body.matchAll(/\b(?:uniform|in|out)\s+(?:(?:lowp|mediump|highp)\s+)?\w+\s+((?:[^;{}()[\]]|\[[^\]]*\])*);/g)) {
      for (const part of d[1].split(',')) {
        const n = /^\s*([A-Za-z_]\w*)\s*(?:\[[^\]]*\])?\s*$/.exec(part);
        if (n) { declared.add(n[1]); declaredInFile.add(n[1]); names++; }
      }
    }
    // A local may legitimately carry the prefix, so count any ordinary declaration too.
    for (const d of body.matchAll(/\b\w+\s+(u[A-Z]\w*)\s*[=;,]/g)) declared.add(d[1]);
    // Every uXxx the body mentions has to be one of them.
    // ⚠ UNIFORMS ONLY, NOT ATTRIBUTES. The aXxx prefix is the attribute convention here, but it is
    // also just a name: context.js has a local `float aTop` for the top face's alpha, and a first
    // cut flagged it and its sibling. An attribute typo is caught by the JS half below instead,
    // which is the side it would be made on.
    for (const u of body.matchAll(/\b(u[A-Z]\w*)\b/g)) {
      if (!declared.has(u[1])) problems.push(`${f}: shader uses ${u[1]}, which it never declares`);
    }
    // ── ⚠ AND A SCREAMING_CAPS NAME, WHICH IS HOW A JS CONSTANT LEAKS INTO GLSL ──────────────
    // A tuning number lives as a module const beside the shader and then gets spelled into the
    // source as a bare identifier. That is not a wrong number, it is a COMPILE failure, and the
    // throw takes the whole GL world pass down with it: the city falls back to 2-D mid-frame, so
    // terrain comes out the wrong biome and a massif keeps its hairlines and loses its faces.
    // SNOW_REACH and SNOW_GAIN shipped that way in billboards.js and neither rule above could
    // see it — neither is a uXxx, and neither is a name the JS asks the linker for by string.
    // ⚠ INTERPOLATIONS ARE CUT FIRST. ${HEIGHT_FOG_GLSL} is JavaScript, resolved before the
    // string ever reaches a compiler, so the name inside it is not a GLSL identifier at all — a
    // first cut without the cut reported every injected snippet in the directory.
    const bare = body.replace(/\$\{[^}]*\}/g, ' ');
    const capsOk = new Set(substituted);
    for (const d of bare.matchAll(/#define\s+([A-Z_][A-Z0-9_]*)/g)) capsOk.add(d[1]);
    // a name only tested by #ifdef/#ifndef/defined() is a switch the JS may set, not a value
    for (const d of bare.matchAll(/(?:#ifn?def\s+|defined\s*\(\s*)([A-Z_][A-Z0-9_]*)/g)) capsOk.add(d[1]);
    // ⚠ EVERY DECLARATOR, NOT JUST THE FIRST. `const float GE_WARP = 80.0, GE_WARP_F = 0.0055;`
    // declares two names and a regex that stops at the first one invents a finding about the
    // second — the same multi-declarator trap `imports:smoke` records against its own scanner.
    for (const d of bare.matchAll(/\b(?:const\s+)?(?:float|int|uint|bool|[iub]?vec[234]|mat[234])\s+([^;{}]*);/g)) {
      for (const part of d[1].split(',')) {
        const m2 = /^\s*([A-Za-z_]\w*)/.exec(part);
        if (m2 && /^[A-Z_][A-Z0-9_]*$/.test(m2[1])) capsOk.add(m2[1]);
        if (m2 && RESERVED.has(m2[1])) problems.push(`${f}: shader declares a variable called '${m2[1]}', which GLSL reserves`);
      }
    }
    for (const u of bare.matchAll(/\b([A-Z][A-Z0-9]*_[A-Z0-9_]*)\b/g)) {
      if (!capsOk.has(u[1]) && ![...genPrefixes].some((p) => u[1].startsWith(p))) problems.push(`${f}: shader uses ${u[1]}, which it never declares — a JS const is not a GLSL one`);
    }
  }
  if (!bodies.length) continue;
  // …and every name the JavaScript asks the linker for by string.
  for (const q of src.matchAll(/get(?:Uniform|Attrib)Location\s*\(\s*\w+\s*,\s*'([^']+)'/g)) {
    asks++;
    if (!declaredInFile.has(q[1])) problems.push(`${f}: JS asks for '${q[1]}', which no shader in the file declares`);
  }
  // The same question through the one-letter helper these files use.
  for (const q of src.matchAll(/\bU\(\s*'([^']+)'\s*\)/g)) {
    asks++;
    if (!declaredInFile.has(q[1])) problems.push(`${f}: JS asks for '${q[1]}', which no shader in the file declares`);
  }
}

const uniq = [...new Set([...problems, ...lostSwaps])];
if (uniq.length) {
  console.error('\n✗ glsl-smoke — ' + uniq.length + ' bad name(s):');
  for (const p of uniq) console.error('  ' + p);
  process.exit(1);
}
console.log(`✓ glsl-smoke: ${shaders} shaders over ${files.length} files, ${names} declarations, ${asks} lookups — every name a shader uses and every name the JS asks for is declared.`);
